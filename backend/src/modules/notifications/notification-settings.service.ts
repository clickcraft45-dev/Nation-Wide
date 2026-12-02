import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  NotificationSettingDto,
  UpdateNotificationSettingDto,
} from '@nationwide/shared-types';
import { PrismaService } from '../../database/prisma.service';
import { NOTIFICATION_CATALOG, isSwitchable } from './notification-catalog';
import { renderMessageBody } from './message-bodies';

export interface NotificationChannels {
  whatsapp: boolean;
  push: boolean;
}

const ALL_ON: NotificationChannels = { whatsapp: true, push: true };
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Every variable shows as "{name}", so the admin sees where the customer's own details go
 * instead of a fallback sentence they would never actually read.
 */
const PLACEHOLDERS = new Proxy(
  {},
  {
    get: (_target, key) => (typeof key === 'string' ? `{${key}}` : undefined),
  },
);

/**
 * Admin switches for the automatic customer messages (see NOTIFICATION_CATALOG). Read on every
 * send rather than cached, so a switch takes effect for the very next message on every server.
 */
@Injectable()
export class NotificationSettingsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Which channels may carry this message. Anything not in the catalog is always on. */
  async channelsFor(template: string): Promise<NotificationChannels> {
    if (!isSwitchable(template)) return ALL_ON;
    const row = await this.prisma.notificationSetting.findUnique({
      where: { template },
    });
    if (!row) return ALL_ON;
    return { whatsapp: row.whatsappEnabled, push: row.pushEnabled };
  }

  async list(): Promise<NotificationSettingDto[]> {
    const since = new Date(Date.now() - 30 * DAY_MS);
    const templates = NOTIFICATION_CATALOG.map((e) => e.template);
    const [rows, counts] = await Promise.all([
      this.prisma.notificationSetting.findMany({
        where: { template: { in: templates } },
      }),
      this.prisma.notification.groupBy({
        by: ['template', 'status'],
        where: { template: { in: templates }, createdAt: { gte: since } },
        _count: { _all: true },
      }),
    ]);

    const editorIds = [
      ...new Set(
        rows.map((r) => r.updatedById).filter((id): id is string => !!id),
      ),
    ];
    const editors = editorIds.length
      ? await this.prisma.adminUser.findMany({
          where: { id: { in: editorIds } },
          select: { id: true, name: true, email: true },
        })
      : [];
    const editorName = new Map(editors.map((e) => [e.id, e.name ?? e.email]));
    const byTemplate = new Map(rows.map((r) => [r.template, r]));

    return NOTIFICATION_CATALOG.map((entry) => {
      const row = byTemplate.get(entry.template);
      const mine = counts.filter((c) => c.template === entry.template);
      return {
        template: entry.template,
        group: entry.group,
        label: entry.label,
        trigger: entry.trigger,
        preview: renderMessageBody(entry.template, PLACEHOLDERS),
        whatsappEnabled: row?.whatsappEnabled ?? true,
        pushEnabled: row?.pushEnabled ?? true,
        last30Days: {
          total: mine.reduce((sum, c) => sum + c._count._all, 0),
          failed: mine
            .filter((c) => c.status === 'FAILED')
            .reduce((sum, c) => sum + c._count._all, 0),
        },
        updatedAt: row?.updatedAt.toISOString() ?? null,
        updatedByName: row?.updatedById
          ? (editorName.get(row.updatedById) ?? null)
          : null,
      };
    });
  }

  async update(
    template: string,
    dto: UpdateNotificationSettingDto,
    actorId: string,
  ): Promise<NotificationSettingDto> {
    if (!isSwitchable(template)) {
      throw new NotFoundException('There is no switch for that message.');
    }
    const before = await this.channelsFor(template);
    const after = {
      whatsappEnabled: dto.whatsappEnabled ?? before.whatsapp,
      pushEnabled: dto.pushEnabled ?? before.push,
    };

    await this.prisma.$transaction([
      this.prisma.notificationSetting.upsert({
        where: { template },
        create: { template, ...after, updatedById: actorId },
        update: { ...after, updatedById: actorId },
      }),
      // Switching off a customer message is a decision someone may have to answer for later.
      this.prisma.auditLog.create({
        data: {
          actorId,
          action: 'NOTIFICATION_SETTING_CHANGED',
          entity: 'NotificationSetting',
          entityId: template,
          before: {
            whatsappEnabled: before.whatsapp,
            pushEnabled: before.push,
          },
          after,
        },
      }),
    ]);

    const all = await this.list();
    return all.find((s) => s.template === template)!;
  }
}
