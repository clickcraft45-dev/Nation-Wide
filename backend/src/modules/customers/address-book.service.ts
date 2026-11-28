import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  ConsigneeSuggestionDto,
  SavedPickupAddressDto,
  AddressBookDto,
  SavedItemDto,
  ShipmentItemDto,
} from '@nationwide/shared-types';
import { PrismaService } from '../../database/prisma.service';
import { SaveItemDto } from './dto/save-item.dto';

const RECENT_RECIPIENTS = 20;

type Db = PrismaService | Prisma.TransactionClient;

function toSavedItemDto(item: {
  id: string;
  category: string | null;
  description: string;
  hsCode: string | null;
  unitValue: number;
}): SavedItemDto {
  return {
    id: item.id,
    category: item.category,
    description: item.description,
    hsCode: item.hsCode,
    unitValue: item.unitValue,
  };
}

/**
 * What a booking form can prefill for a customer. The pickup address and the recipients are read
 * straight off their past bookings rather than kept in tables of their own: every booking already
 * records them, so "save it for next time" is simply "book it", and an overwritten address becomes
 * the new default the moment it is used. Contents are the exception — they get a real table
 * (SavedItem) because the customer edits and deletes them directly.
 */
const RECENT_PICKUP_ADDRESSES = 20;
const CONSIGNEE_RESULTS = 25;

function toPickupAddress(p: {
  pickupContactName: string;
  pickupContactPhone: string;
  pickupContactAltPhone?: string | null;
  pickupAddressLine1: string;
  pickupAddressLine2: string | null;
  pickupCity: string;
  pickupState: string;
  pickupPostalCode: string;
  pickupLatitude: number | null;
  pickupLongitude: number | null;
}): SavedPickupAddressDto {
  return {
    contactName: p.pickupContactName,
    contactPhone: p.pickupContactPhone,
    contactAltPhone: p.pickupContactAltPhone ?? null,
    addressLine1: p.pickupAddressLine1,
    addressLine2: p.pickupAddressLine2,
    city: p.pickupCity,
    state: p.pickupState,
    postalCode: p.pickupPostalCode,
    latitude: p.pickupLatitude,
    longitude: p.pickupLongitude,
  };
}

@Injectable()
export class AddressBookService {
  constructor(private readonly prisma: PrismaService) {}

  async get(customerId: string): Promise<AddressBookDto> {
    const [lastPickup, pickups, recipients, savedItems] = await Promise.all([
      this.prisma.pickupRequest.findFirst({
        where: { customerId, dropAtWarehouse: false },
        orderBy: { createdAt: 'desc' },
      }),
      // Every place they have been collected from, so a second warehouse or a relative's house
      // can be picked again rather than retyped.
      this.prisma.pickupRequest.findMany({
        where: { customerId, dropAtWarehouse: false },
        orderBy: { createdAt: 'desc' },
        distinct: [
          'pickupContactName',
          'pickupContactPhone',
          'pickupAddressLine1',
          'pickupPostalCode',
        ],
        take: RECENT_PICKUP_ADDRESSES,
      }),
      this.prisma.quote.findMany({
        where: { customerId, destAddressLine1: { not: null } },
        orderBy: { updatedAt: 'desc' },
        distinct: [
          'destName',
          'destPhone',
          'destAddressLine1',
          'destPostalCode',
          'destCountry',
        ],
        take: RECENT_RECIPIENTS,
      }),
      this.prisma.savedItem.findMany({
        where: { customerId },
        orderBy: { description: 'asc' },
      }),
    ]);

    return {
      lastPickup: lastPickup ? toPickupAddress(lastPickup) : null,
      pickupAddresses: pickups.map(toPickupAddress),
      recipients: recipients.map((q) => ({
        // What went to this address last time, so picking the name brings the goods back.
        lastItems: (q.items as ShipmentItemDto[] | null) ?? null,
        name: q.destName ?? '',
        phone: q.destPhone ?? '',
        alternatePhone: q.destAltPhone,
        addressLine1: q.destAddressLine1 ?? '',
        addressLine2: q.destAddressLine2,
        city: q.destCity ?? '',
        state: q.destState ?? '',
        postalCode: q.destPostalCode ?? '',
        country: q.destCountry,
      })),
      savedItems: savedItems.map(toSavedItemDto),
    };
  }

  /**
   * Consignees across every booking, for the admin typing a name, phone or PIN on the AWB and
   * order screens: the matching delivery addresses, newest first, one per distinct address.
   */
  async searchConsignees(query: string): Promise<ConsigneeSuggestionDto[]> {
    const q = query.trim();
    if (q.length < 2) return [];
    const digits = q.replace(/\D/g, '');
    const rows = await this.prisma.quote.findMany({
      where: {
        destAddressLine1: { not: null },
        OR: [
          { destName: { contains: q, mode: 'insensitive' } },
          { destCity: { contains: q, mode: 'insensitive' } },
          { destPostalCode: { startsWith: q, mode: 'insensitive' } },
          ...(digits.length >= 4 ? [{ destPhone: { contains: digits } }] : []),
        ],
      },
      orderBy: { updatedAt: 'desc' },
      distinct: [
        'destName',
        'destPhone',
        'destAddressLine1',
        'destPostalCode',
        'destCountry',
      ],
      take: CONSIGNEE_RESULTS,
      include: { customer: { select: { name: true } } },
    });
    return rows.map((q) => ({
      customerId: q.customerId,
      customerName: q.customer.name,
      lastItems: (q.items as ShipmentItemDto[] | null) ?? null,
      name: q.destName ?? '',
      phone: q.destPhone ?? '',
      alternatePhone: q.destAltPhone,
      addressLine1: q.destAddressLine1 ?? '',
      addressLine2: q.destAddressLine2,
      city: q.destCity ?? '',
      state: q.destState ?? '',
      postalCode: q.destPostalCode ?? '',
      country: q.destCountry,
    }));
  }

  /** Remembers what was just shipped — an existing description is updated with the new value. */
  async remember(
    customerId: string,
    items: {
      description: string;
      unitValue: number;
      hsCode?: string | null;
      category?: string | null;
    }[],
    db: Db = this.prisma,
  ): Promise<void> {
    for (const item of items) {
      const data = {
        unitValue: item.unitValue,
        hsCode: item.hsCode?.trim() || null,
        category: item.category?.trim() || null,
      };
      await db.savedItem.upsert({
        where: {
          customerId_description: {
            customerId,
            description: item.description.trim(),
          },
        },
        create: { customerId, description: item.description.trim(), ...data },
        update: data,
      });
    }
  }

  async create(customerId: string, dto: SaveItemDto): Promise<SavedItemDto> {
    try {
      await this.remember(customerId, [dto]);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2003'
      ) {
        throw new NotFoundException(`Customer ${customerId} not found`);
      }
      throw error;
    }
    const saved = await this.prisma.savedItem.findUniqueOrThrow({
      where: {
        customerId_description: {
          customerId,
          description: dto.description.trim(),
        },
      },
    });
    return toSavedItemDto(saved);
  }

  async update(
    customerId: string,
    id: string,
    dto: SaveItemDto,
  ): Promise<SavedItemDto> {
    try {
      // Scoped by customerId too, so one customer can never edit another's item by guessing an id.
      const updated = await this.prisma.savedItem.updateMany({
        where: { id, customerId },
        data: {
          description: dto.description.trim(),
          unitValue: dto.unitValue,
          hsCode: dto.hsCode?.trim() || null,
          category: dto.category?.trim() || null,
        },
      });
      if (updated.count === 0) {
        throw new NotFoundException(`Saved item ${id} not found`);
      }
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'Another saved item already has this description',
        );
      }
      throw error;
    }
    return toSavedItemDto(
      await this.prisma.savedItem.findUniqueOrThrow({ where: { id } }),
    );
  }

  async remove(customerId: string, id: string): Promise<void> {
    const deleted = await this.prisma.savedItem.deleteMany({
      where: { id, customerId },
    });
    if (deleted.count === 0) {
      throw new NotFoundException(`Saved item ${id} not found`);
    }
  }
}
