import {
  BadGatewayException,
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import {
  IsEmail,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { JwtPayload } from '../auth/types/jwt-payload.type';
import { MailService } from './mail.service';
import { manualMessage } from './mail.templates';

class SendManualEmailDto {
  @IsEmail()
  to!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  subject!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(10_000)
  body!: string;

  @IsOptional()
  @IsEmail()
  replyTo?: string;
}

// What an admin may attach. Documents and pictures only: by extension, because the type a browser
// reports is whatever the sender's machine guessed, and nothing here may be an executable, a
// script or an SVG/HTML file that would run if opened from the message.
const ATTACHMENT_EXTENSIONS = new Set([
  'pdf',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'csv',
  'txt',
]);
const MAX_ATTACHMENTS = 5;
// Brevo's API refuses more than about 4 MB of attachments in one message.
const MAX_ATTACHMENT_TOTAL_BYTES = 4 * 1024 * 1024;

function attachmentName(original: string): string {
  // No path, no control characters, and short enough to display in a mail client.
  const base = original.split(/[\\/]/).pop() ?? 'attachment';
  // eslint-disable-next-line no-control-regex
  return base.replace(/[\u0000-\u001f]/g, '').slice(0, 100) || 'attachment';
}

// A send is irreversible and goes out under the company's domain, so this is rate-limited even
// though the caller is already an authenticated admin: 20 per minute is far above real use and
// well below what a compromised session could do to the sending reputation.
const MANUAL_MAIL_THROTTLE = { default: { limit: 20, ttl: 60_000 } };

/**
 * One-off email composed by an admin — a reply to an enquiry, a note to a customer, a nudge to a
 * partner. Rendered into the same branded shell as every other transactional message so a manual
 * note is not visually distinguishable from an automated one.
 */
@Controller('admin/mail')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminMailController {
  private readonly logger = new Logger(AdminMailController.name);

  constructor(private readonly mail: MailService) {}

  // Multipart, so a file can travel with the text. With no file it is the same form fields.
  @Throttle(MANUAL_MAIL_THROTTLE)
  @Post('send')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FilesInterceptor('files', MAX_ATTACHMENTS, {
      storage: memoryStorage(),
      limits: { fileSize: MAX_ATTACHMENT_TOTAL_BYTES },
      fileFilter: (_req, file, callback) => {
        const extension = file.originalname.split('.').pop()?.toLowerCase();
        if (!extension || !ATTACHMENT_EXTENSIONS.has(extension)) {
          callback(
            new BadRequestException(
              'Attach a PDF, image, Word, Excel, CSV or text file',
            ),
            false,
          );
          return;
        }
        callback(null, true);
      },
    }),
  )
  async send(
    @Body() dto: SendManualEmailDto,
    @CurrentUser() user: JwtPayload,
    @UploadedFiles() files: Express.Multer.File[] = [],
  ): Promise<{ message: string }> {
    const total = files.reduce((sum, file) => sum + file.size, 0);
    if (total > MAX_ATTACHMENT_TOTAL_BYTES) {
      throw new BadRequestException(
        'The attachments add up to more than 4 MB. Send fewer or smaller files.',
      );
    }
    const message = manualMessage(dto.to, dto.subject, dto.body, dto.replyTo);
    const sent = await this.mail.send({
      ...message,
      attachments: files.map((file) => ({
        name: attachmentName(file.originalname),
        content: file.buffer,
      })),
    });

    // Unlike the fire-and-forget alerts, the admin is watching this one — reporting success for
    // a message that never left would be a lie they act on.
    if (!sent) {
      throw new BadGatewayException(
        'The email could not be sent. Check the mail provider configuration and try again.',
      );
    }

    // Who sent what to whom, for the audit trail. Never the body.
    this.logger.log(
      `Manual email sent by ${user.sub} to ${dto.to} — "${dto.subject}"${
        files.length ? ` (${files.length} attachment(s))` : ''
      }`,
    );
    return { message: `Email sent to ${dto.to}.` };
  }
}
