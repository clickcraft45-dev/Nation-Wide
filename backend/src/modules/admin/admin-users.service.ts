import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { Prisma } from '@prisma/client';
import type { AdminUser } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { CreateAdminUserDto } from './dto/create-admin-user.dto';
import { UpdateAdminUserDto } from './dto/update-admin-user.dto';

const PASSWORD_HASH_ROUNDS = 10;

/**
 * Only a SUPER_ADMIN may create a SUPER_ADMIN, give anyone that role, or touch an existing one
 * (edit, demote, deactivate, reset the password, delete). Without this an ADMIN could promote
 * themselves through a colleague, or reset a super admin's password and sign in as them, which
 * makes the role boundary decorative. `roles` are every role the request involves: the target's
 * current role and the one being set.
 */
function assertMaySuperAdmin(
  actorRole: string,
  ...roles: (string | undefined)[]
): void {
  if (actorRole !== 'SUPER_ADMIN' && roles.includes('SUPER_ADMIN')) {
    throw new ForbiddenException(
      'Only a super admin can create, change or remove a super admin.',
    );
  }
}

/**
 * Every internal account. PICKUP_PARTNER is included so one screen manages all staff — a role
 * change between the office and the field is then an edit, not a delete-and-recreate that would
 * orphan the person's history. PickupPartnersService still owns partner *creation* (and the
 * application-approval path that calls it); this service owns listing, editing and removal.
 *
 * CUSTOMER never appears: customers are rows in the customers table, and an AdminUser carrying
 * that role would be able to authenticate with no usable surface anywhere in the app.
 */
const MANAGED_ROLES: Prisma.EnumAdminRoleFilter = {
  in: ['ADMIN', 'SUPER_ADMIN', 'PICKUP_PARTNER'],
};

/**
 * Admin account management — the gap PickupPartnersService's own comment names: until now
 * Admin rows could only be created by the seed script, and a role could never be changed.
 *
 * DELETE exists only for accounts that never did anything. AdminUser is the target of thirteen
 * foreign keys (audit logs, quoted quotes, assigned pickups, issued invoices, ...) and Postgres
 * refuses to remove a referenced row — correctly, because erasing the actor would erase who
 * priced a quote or issued a statutory invoice. So remove() lets the database decide: a typo
 * account with no history is deleted outright, and anything with history is refused with a
 * message pointing at deactivation, which remains the terminal state for a real account.
 */
@Injectable()
export class AdminUsersService {
  constructor(private readonly prisma: PrismaService) {}

  findAll(): Promise<AdminUser[]> {
    return this.prisma.adminUser.findMany({
      where: { role: MANAGED_ROLES },
      orderBy: { createdAt: 'desc' },
    });
  }

  async create(
    dto: CreateAdminUserDto,
    actorId: string,
    actorRole: string,
  ): Promise<AdminUser> {
    assertMaySuperAdmin(actorRole, dto.role);
    // Checked against the whole table, not just admin rows: email is globally unique, so a
    // clash with a customer-facing pickup partner must report the conflict rather than a
    // confusing P2002 from Prisma.
    const existing = await this.prisma.adminUser.findUnique({
      where: { email: dto.email },
    });
    if (existing) {
      throw new BadRequestException(
        `An account with email ${dto.email} already exists`,
      );
    }

    const passwordHash = await bcrypt.hash(dto.password, PASSWORD_HASH_ROUNDS);
    const created = await this.prisma.adminUser.create({
      data: {
        email: dto.email,
        passwordHash,
        role: dto.role,
        name: dto.name,
        phone: dto.phone,
        alternatePhone: dto.alternatePhone || null,
      },
    });

    await this.audit(
      actorId,
      'ADMIN_USER_CREATED',
      created.id,
      {},
      {
        email: created.email,
        role: created.role,
      },
    );
    return created;
  }

  async update(
    id: string,
    dto: UpdateAdminUserDto,
    actorId: string,
    actorRole: string,
  ): Promise<AdminUser> {
    const existing = await this.findManagedOrThrow(id);
    assertMaySuperAdmin(actorRole, existing.role, dto.role);

    // Self-lockout guard. An admin demoting or deactivating their own account is how an
    // organisation ends up with no one who can administer it — and there is no recovery path
    // in the app, only a hand-written database UPDATE.
    if (id === actorId) {
      if (dto.role && dto.role !== existing.role) {
        throw new ForbiddenException('You cannot change your own role');
      }
      if (dto.isActive === false) {
        throw new ForbiddenException('You cannot deactivate your own account');
      }
    }

    // Losing the last privileged account locks everyone out just as effectively as self-demotion.
    // SUPER_ADMIN counts here too: it is the role that can reach everything, so demoting the last
    // one is the very thing this guard exists to refuse.
    const isPrivileged =
      existing.role === 'ADMIN' || existing.role === 'SUPER_ADMIN';
    const demoted =
      dto.role !== undefined &&
      dto.role !== 'ADMIN' &&
      dto.role !== 'SUPER_ADMIN';
    const losingAdmin = isPrivileged && (demoted || dto.isActive === false);
    if (losingAdmin && (await this.activeAdminCount()) <= 1) {
      throw new BadRequestException(
        'This is the last active admin — promote another admin first',
      );
    }

    const updated = await this.prisma.adminUser.update({
      where: { id },
      data: {
        ...dto,
        // Deactivation has to end existing sessions, not just block new logins. The refresh
        // token is the long-lived credential; clearing it means the next refresh fails and the
        // access token expires on its own within JWT_ACCESS_EXPIRES_IN.
        ...(dto.isActive === false ? { hashedRefreshToken: null } : {}),
      },
    });

    await this.audit(
      actorId,
      'ADMIN_USER_UPDATED',
      id,
      { role: existing.role, isActive: existing.isActive, name: existing.name },
      { role: updated.role, isActive: updated.isActive, name: updated.name },
    );
    return updated;
  }

  async resetPassword(
    id: string,
    password: string,
    actorId: string,
    actorRole: string,
  ): Promise<AdminUser> {
    const existing = await this.findManagedOrThrow(id);
    assertMaySuperAdmin(actorRole, existing.role);
    const passwordHash = await bcrypt.hash(password, PASSWORD_HASH_ROUNDS);

    const updated = await this.prisma.adminUser.update({
      where: { id },
      // Same reasoning as deactivation: a password reset that leaves existing sessions alive
      // does not lock out whoever the reset was protecting against.
      data: { passwordHash, hashedRefreshToken: null },
    });

    // The new password is never an audit value — this records that a reset happened, not what to.
    await this.audit(actorId, 'ADMIN_USER_PASSWORD_RESET', id, {}, {});
    return updated;
  }

  /**
   * Removes an account that never did anything — a typo, a duplicate, an application approved
   * twice. Anything that has acted in the system is refused, because the thirteen foreign keys
   * pointing at admin_users are what record who priced a quote or issued a statutory invoice.
   *
   * The reference check is Postgres's own: attempting the delete and catching P2003 is both
   * simpler and more reliable than counting thirteen relations by hand, which would silently go
   * stale the next time someone adds a fourteenth.
   */
  async remove(id: string, actorId: string, actorRole: string): Promise<void> {
    const existing = await this.findManagedOrThrow(id);
    assertMaySuperAdmin(actorRole, existing.role);

    // Same two lockout guards as update() — deleting yourself or the last admin is worse than
    // demoting either, and has no recovery path inside the app.
    if (id === actorId) {
      throw new ForbiddenException('You cannot delete your own account');
    }
    const privileged =
      existing.role === 'ADMIN' || existing.role === 'SUPER_ADMIN';
    if (privileged && (await this.activeAdminCount()) <= 1) {
      throw new BadRequestException(
        'This is the last active admin — promote another admin first',
      );
    }

    try {
      await this.prisma.adminUser.delete({ where: { id } });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2003'
      ) {
        throw new ConflictException(
          'This account has activity recorded against it and cannot be deleted. Deactivate it instead — that ends every session and blocks sign-in, while keeping the record of what they did.',
        );
      }
      throw error;
    }

    await this.audit(
      actorId,
      'ADMIN_USER_DELETED',
      id,
      { email: existing.email, role: existing.role },
      {},
    );
  }

  // The account that can still reach everything. Deactivating or demoting the last one locks the
  // company out of its own dashboards, and there is no way back in through the app.
  private activeAdminCount(): Promise<number> {
    return this.prisma.adminUser.count({
      where: { role: { in: ['ADMIN', 'SUPER_ADMIN'] }, isActive: true },
    });
  }

  private async findManagedOrThrow(id: string): Promise<AdminUser> {
    const user = await this.prisma.adminUser.findUnique({ where: { id } });
    // A CUSTOMER-role row (none exist today) must still 404 rather than become editable here.
    if (!user || user.role === 'CUSTOMER') {
      throw new NotFoundException(`Admin user ${id} not found`);
    }
    return user;
  }

  private audit(
    actorId: string,
    action: string,
    entityId: string,
    before: Prisma.InputJsonValue,
    after: Prisma.InputJsonValue,
  ) {
    return this.prisma.auditLog.create({
      data: { actorId, action, entity: 'AdminUser', entityId, before, after },
    });
  }
}
