import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UploadedFiles,
  UseGuards,
} from '@nestjs/common';
import type {
  B2bOrderResultDto,
  PaymentUpiDto,
  PickupDocumentsDto,
  PickupRequestDto,
  PickupSignatureDto,
  SignatureTermsDto,
  PickupSpotsDto,
  RecalculatePreviewDto,
  ResolvedMapsUrlDto,
} from '@nationwide/shared-types';
import { IsLatitude, IsLongitude, IsString, MaxLength } from 'class-validator';
import { Type } from 'class-transformer';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { JwtPayload } from '../auth/types/jwt-payload.type';
import { PickupRequestsService } from '../pickup-requests/pickup-requests.service';
import { toPickupRequestDto } from '../pickup-requests/pickup-requests.mapper';
import { QueryPickupRequestsDto } from '../pickup-requests/dto/query-pickup-requests.dto';
import { AssignPartnerDto } from '../pickup-requests/dto/assign-partner.dto';
import { RecalculateWeightDto } from '../pickup-requests/dto/recalculate-weight.dto';
import { VerifyPickupRequestDto } from '../pickup-requests/dto/verify-pickup-request.dto';
import { CollectPaymentDto } from '../pickup-requests/dto/collect-payment.dto';
import { DoorDiscountDto } from '../pickup-requests/dto/door-discount.dto';
import { AcceptParcelDto } from '../pickup-requests/dto/accept-parcel.dto';
import { RejectParcelDto } from '../pickup-requests/dto/reject-parcel.dto';
import {
  CancelPickupDto,
  ReschedulePickupDto,
} from '../pickup-requests/dto/reschedule-pickup.dto';
import { UpdatePickupAddressDto } from '../pickup-requests/dto/update-pickup-address.dto';
import { UpdateShipperDetailsDto } from '../pickup-requests/dto/update-shipper-details.dto';
import { AdminCreatePickupOrderDto } from '../pickup-requests/dto/admin-create-pickup-order.dto';
import { PhotosUpload, requireFiles } from '../pickup-requests/image-upload';
import { SignatureUpload } from '../pickup-requests/signature';
import { SignPickupDto } from '../pickup-requests/dto/sign-pickup.dto';
import {
  KycDocumentDto,
  UploadPickupPhotosDto,
} from '../pickup-requests/dto/pickup-photos.dto';
import { resolveMapsUrl } from '../pickup-requests/maps-url';
import { findPickupSpots } from '../pickup-requests/pickup-spots';

class PickupSpotsQueryDto {
  @Type(() => Number)
  @IsLatitude()
  latitude!: number;

  @Type(() => Number)
  @IsLongitude()
  longitude!: number;
}

class CarriersQueryDto {
  @IsString()
  @MaxLength(100)
  country!: string;
}

class ResolveMapsUrlDto {
  @IsString()
  @MaxLength(2000)
  url!: string;
}

// Admin oversight of the pre-order pickup-request pipeline — assign/reassign a Pickup Partner,
// monitor progress, review verification/payment history. The verification/payment/acceptance
// actions below exist ONLY for warehouse drop-offs, which admin handles at the warehouse instead
// of a partner; the service refuses them on any other pickup (findOneForPartner's asAdmin).
@Controller('admin/pickup-requests')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminPickupRequestsController {
  constructor(private readonly pickupRequestsService: PickupRequestsService) {}

  // Ahead of :id — a warehouse drop-off is worked on the same screen as a doorstep pickup, so
  // the admin handling one picks an approver from the same list a partner would.
  @Get('due-approvers')
  listDueApprovers(): Promise<{ id: string; name: string }[]> {
    return this.pickupRequestsService.listDueApprovers();
  }

  // Ahead of :id. The UPI QR shown at the warehouse counter is drawn from this.
  @Get('payment-upi')
  paymentUpi(): Promise<PaymentUpiDto> {
    return this.pickupRequestsService.paymentUpi();
  }

  @Get()
  async findAll(
    @Query() query: QueryPickupRequestsDto,
  ): Promise<PickupRequestDto[]> {
    const pickupRequests =
      await this.pickupRequestsService.findAllForAdmin(query);
    return pickupRequests.map(toPickupRequestDto);
  }

  /**
   * Staff booking for a customer (phone-in / walk-in): one collection, one or many delivery
   * addresses, assigned straight to a partner. The result says what happened to each shipment.
   */
  @Post()
  create(
    @Body() dto: AdminCreatePickupOrderDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<B2bOrderResultDto[]> {
    return this.pickupRequestsService.createForAdmin(dto, user.sub);
  }

  // Turns a pasted Google Maps link into a pin, so staff can check it before booking. Registered
  // ahead of :id routes; only Google's own hosts are ever fetched (see maps-url.ts).
  @Post('resolve-maps-url')
  async resolveMapsUrl(
    @Body() dto: ResolveMapsUrlDto,
  ): Promise<ResolvedMapsUrlDto> {
    const resolved = await resolveMapsUrl(dto.url);
    return {
      latitude: resolved?.latitude ?? null,
      longitude: resolved?.longitude ?? null,
    };
  }

  // The building at the pin, its entrances and stopping points, so staff can pin the gate.
  // Ahead of :id. Empty when Google has no building data there or no server key is configured.
  @Get('pickup-spots')
  pickupSpots(@Query() query: PickupSpotsQueryDto): Promise<PickupSpotsDto> {
    return findPickupSpots(query.latitude, query.longitude);
  }

  // The carriers that ship to a country, for staff picking one while booking. Ahead of :id.
  @Get('carriers')
  carriersForCountry(
    @Query() query: CarriersQueryDto,
  ): Promise<{ id: string; name: string }[]> {
    return this.pickupRequestsService.carriersForCountry(query.country);
  }

  @Get(':id')
  async findOne(@Param('id') id: string): Promise<PickupRequestDto> {
    const pickupRequest = await this.pickupRequestsService.findOne(id);
    return toPickupRequestDto(pickupRequest);
  }

  // Photos taken at the door: the customer's ID document (kept on the customer, reused next time)
  // and the parcel itself.
  //
  // Staff upload here as BACK OFFICE: no "are you at the door" guards, and no requirement that
  // the pickup still be open. A partner's photo is evidence taken at pickup and keeps its strict
  // rules; an admin attaching the ID a customer emailed in a week later is bookkeeping, and
  // refusing it (which is what happened, because a pickup behind an order is COMPLETED) left the
  // gap permanently unfillable. The audit log records which of the two it was.
  @Post(':id/photos')
  @PhotosUpload()
  async uploadPhotos(
    @Param('id') id: string,
    @UploadedFiles() files: Express.Multer.File[] | undefined,
    @Body() dto: UploadPickupPhotosDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<PickupRequestDto> {
    return toPickupRequestDto(
      await this.pickupRequestsService.savePhotos(
        id,
        dto.kind,
        requireFiles(files),
        dto.labels,
        user.sub,
        true,
        true,
      ),
    );
  }

  @Delete(':id/photos/:photoId')
  async deletePhoto(
    @Param('id') id: string,
    @Param('photoId') photoId: string,
    @CurrentUser() user: JwtPayload,
  ): Promise<PickupRequestDto> {
    return toPickupRequestDto(
      await this.pickupRequestsService.deletePhoto(
        id,
        photoId,
        user.sub,
        true,
        true,
      ),
    );
  }

  @Patch(':id/kyc-document')
  async setKycDocument(
    @Param('id') id: string,
    @Body() dto: KycDocumentDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<PickupRequestDto> {
    return toPickupRequestDto(
      await this.pickupRequestsService.setKycDocument(
        id,
        dto,
        user.sub,
        true,
        true,
      ),
    );
  }

  // The customer's signature accepting the terms: what they are shown, the drawing itself, and
  // the record read back.
  @Get(':id/signature-terms')
  signatureTerms(
    @Param('id') id: string,
    @CurrentUser() user: JwtPayload,
  ): Promise<SignatureTermsDto> {
    return this.pickupRequestsService.signatureTerms(id, user.sub, true);
  }

  @Post(':id/signature')
  @SignatureUpload()
  async sign(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() dto: SignPickupDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<PickupRequestDto> {
    return toPickupRequestDto(
      await this.pickupRequestsService.saveSignature(
        id,
        file,
        dto.signedByName,
        user.sub,
        true,
      ),
    );
  }

  @Get(':id/signature')
  signature(
    @Param('id') id: string,
    @CurrentUser() user: JwtPayload,
  ): Promise<PickupSignatureDto> {
    return this.pickupRequestsService.signature(id, user.sub, true);
  }

  @Get(':id/documents')
  documents(
    @Param('id') id: string,
    @CurrentUser() user: JwtPayload,
  ): Promise<PickupDocumentsDto> {
    return this.pickupRequestsService.documents(id, user.sub, true);
  }

  @Patch(':id/assign')
  async assignPartner(
    @Param('id') id: string,
    @Body() dto: AssignPartnerDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<PickupRequestDto> {
    const pickupRequest = await this.pickupRequestsService.assignPartner(
      id,
      dto.partnerId,
      user.sub,
    );
    return toPickupRequestDto(pickupRequest);
  }

  // Staff correct the address on any pickup before it becomes an order; the partner is told.
  @Patch(':id/address')
  async updateAddress(
    @Param('id') id: string,
    @Body() dto: UpdatePickupAddressDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<PickupRequestDto> {
    return toPickupRequestDto(
      await this.pickupRequestsService.updateAddress(id, dto, user.sub, true),
    );
  }

  // Any pickup nobody has reached yet. A partner who had accepted the old time is asked again.
  @Patch(':id/reschedule')
  async reschedule(
    @Param('id') id: string,
    @Body() dto: ReschedulePickupDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<PickupRequestDto> {
    return toPickupRequestDto(
      await this.pickupRequestsService.reschedule(id, dto, user.sub, true),
    );
  }

  // Before any money is taken. The customer and the partner are told.
  @Patch(':id/cancel')
  async cancel(
    @Param('id') id: string,
    @Body() dto: CancelPickupDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<PickupRequestDto> {
    return toPickupRequestDto(
      await this.pickupRequestsService.cancel(id, dto.reason, user.sub),
    );
  }

  // Duplicates and mistakes only: refused once anyone has worked on the pickup.
  @Delete(':id')
  @HttpCode(204)
  remove(
    @Param('id') id: string,
    @CurrentUser() user: JwtPayload,
  ): Promise<void> {
    return this.pickupRequestsService.remove(id, user.sub);
  }

  // Warehouse drop-off workflow: received -> verify -> payment -> accept/reject.
  @Patch(':id/arrive')
  async arrive(
    @Param('id') id: string,
    @CurrentUser() user: JwtPayload,
  ): Promise<PickupRequestDto> {
    return toPickupRequestDto(
      await this.pickupRequestsService.markArrived(id, user.sub, true),
    );
  }

  @Post(':id/recalculate')
  recalculate(
    @Param('id') id: string,
    @Body() dto: RecalculateWeightDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<RecalculatePreviewDto> {
    return this.pickupRequestsService.recalculate(id, dto, user.sub, true);
  }

  @Patch(':id/verify')
  async verify(
    @Param('id') id: string,
    @Body() dto: VerifyPickupRequestDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<PickupRequestDto> {
    return toPickupRequestDto(
      await this.pickupRequestsService.verify(id, dto, user.sub, true),
    );
  }

  // A discount given at the door, approved by a named admin. Before payment only.
  @Patch(':id/door-discount')
  async applyDoorDiscount(
    @Param('id') id: string,
    @Body() dto: DoorDiscountDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<PickupRequestDto> {
    return toPickupRequestDto(
      await this.pickupRequestsService.applyDoorDiscount(
        id,
        dto,
        user.sub,
        true,
      ),
    );
  }

  // The shipper's details on a warehouse drop-off, taken at the counter for the AWB.
  @Patch(':id/shipper-details')
  async updateShipperDetails(
    @Param('id') id: string,
    @Body() dto: UpdateShipperDetailsDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<PickupRequestDto> {
    return toPickupRequestDto(
      await this.pickupRequestsService.updateShipperDetails(id, dto, user.sub),
    );
  }

  // An amount added at the door, approved by a named admin. Before payment only.
  @Patch(':id/door-surcharge')
  async applyDoorSurcharge(
    @Param('id') id: string,
    @Body() dto: DoorDiscountDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<PickupRequestDto> {
    return toPickupRequestDto(
      await this.pickupRequestsService.applyDoorSurcharge(
        id,
        dto,
        user.sub,
        true,
      ),
    );
  }

  @Patch(':id/collect-payment')
  async collectPayment(
    @Param('id') id: string,
    @Body() dto: CollectPaymentDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<PickupRequestDto> {
    return toPickupRequestDto(
      await this.pickupRequestsService.collectPayment(id, dto, user.sub, true),
    );
  }

  @Patch(':id/accept')
  async acceptParcel(
    @Param('id') id: string,
    @Body() dto: AcceptParcelDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<PickupRequestDto> {
    return toPickupRequestDto(
      await this.pickupRequestsService.acceptParcel(id, dto, user.sub, true),
    );
  }

  @Patch(':id/reject')
  async rejectParcel(
    @Param('id') id: string,
    @Body() dto: RejectParcelDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<PickupRequestDto> {
    return toPickupRequestDto(
      await this.pickupRequestsService.rejectParcel(id, dto, user.sub, true),
    );
  }
}
