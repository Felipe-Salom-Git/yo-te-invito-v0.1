import { Body, Controller, Get, Header, HttpCode, HttpStatus, Param, Patch, Post, Query, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  IMPORT_HARD_MAX_BYTES,
  IMPORT_TEMPLATE_HEADERS,
  contactCorrectionBodySchema,
  identityChangeBodySchema,
  importListQuerySchema,
  importReviewBodySchema,
  manualContactBodySchema,
  type ContactCorrectionBody,
  type IdentityChangeBody,
  type ImportListQuery,
  type ImportReviewBody,
  type ManualContactBody,
} from '@yo-te-invito/shared';
import { z } from 'zod';
import { JwtOrDevAuthGuard } from '../../auth/jwt-or-dev-auth.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { MarketingContext } from '../marketing/marketing-access.util';
import { CurrentMarketingContext } from '../marketing/marketing-context.decorator';
import { MarketingGuard } from '../marketing/marketing.guard';
import { ContactImportHistoryService } from './contact-import-history.service';
import { ContactImportService, type UploadedImportFile } from './contact-import.service';
import { externalContactErrorToHttp } from './external-contact-errors';
import { ExternalContactsService } from './external-contacts.service';

/** Contact data: never stored by browsers, proxies or shared caches. */
const NO_STORE = 'private, no-store';
const idParam = new ZodValidationPipe(z.string().min(1).max(64));
/** Multer cap = the hard ceiling (+1 byte); the real, operator-configured limit is enforced by the service. */
const UPLOAD = { limits: { fileSize: IMPORT_HARD_MAX_BYTES + 1, files: 1, fields: 4, parts: 6 } } as const;

async function run<T>(op: () => Promise<T>): Promise<T> {
  try {
    return await op();
  } catch (error) {
    throw externalContactErrorToHttp(error);
  }
}

const toUpload = (file: Express.Multer.File | undefined): UploadedImportFile | undefined =>
  file ? { buffer: file.buffer, originalname: file.originalname, size: file.size } : undefined;

/** M5.2 — manual capture and controlled correction of external contacts (MARKETING and ADMIN). Tenant/actor from the guard only. */
@Controller('marketing/external-contacts')
@UseGuards(JwtOrDevAuthGuard, MarketingGuard)
export class ExternalContactsController {
  constructor(private readonly contacts: ExternalContactsService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', NO_STORE)
  create(@CurrentMarketingContext() ctx: MarketingContext, @Body(new ZodValidationPipe(manualContactBodySchema)) body: ManualContactBody) {
    return run(() => this.contacts.createManual(ctx, body));
  }

  @Patch(':id')
  @Header('Cache-Control', NO_STORE)
  correct(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', idParam) id: string, @Body(new ZodValidationPipe(contactCorrectionBodySchema)) body: ContactCorrectionBody) {
    return run(() => this.contacts.correct(ctx, id, body));
  }

  @Post(':id/identity-change')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', NO_STORE)
  changeIdentity(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', idParam) id: string, @Body(new ZodValidationPipe(identityChangeBodySchema)) body: IdentityChangeBody) {
    return run(() => this.contacts.changeIdentity(ctx, id, body));
  }
}

/** M5.2 — imports of external contacts. No export of the contact base exists anywhere: the template is a static empty header row. */
@Controller('marketing/contact-imports')
@UseGuards(JwtOrDevAuthGuard, MarketingGuard)
export class ContactImportsController {
  constructor(
    private readonly imports: ContactImportService,
    private readonly history: ContactImportHistoryService,
  ) {}

  /** Empty template (headers only): it carries no data of anyone. */
  @Get('template.csv')
  @Header('Cache-Control', NO_STORE)
  @Header('Content-Disposition', 'attachment; filename="plantilla-contactos.csv"')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  template(): string {
    return `${IMPORT_TEMPLATE_HEADERS.join(',')}\r\n`;
  }

  @Post('validate')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', NO_STORE)
  @UseInterceptors(FileInterceptor('file', UPLOAD))
  validate(@CurrentMarketingContext() ctx: MarketingContext, @UploadedFile() file: Express.Multer.File | undefined, @Body('options') options: unknown) {
    return run(() => this.imports.validate(ctx, toUpload(file), options));
  }

  @Post('confirm')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', NO_STORE)
  @UseInterceptors(FileInterceptor('file', UPLOAD))
  confirm(@CurrentMarketingContext() ctx: MarketingContext, @UploadedFile() file: Express.Multer.File | undefined, @Body('options') options: unknown) {
    return run(() => this.imports.confirm(ctx, toUpload(file), options));
  }

  @Get()
  @Header('Cache-Control', NO_STORE)
  list(@CurrentMarketingContext() ctx: MarketingContext, @Query(new ZodValidationPipe(importListQuerySchema)) query: ImportListQuery) {
    return run(() => this.history.list(ctx, query));
  }

  @Get(':id')
  @Header('Cache-Control', NO_STORE)
  get(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', idParam) id: string) {
    return run(() => this.history.get(ctx, id));
  }

  @Post(':id/review')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', NO_STORE)
  review(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', idParam) id: string, @Body(new ZodValidationPipe(importReviewBodySchema)) body: ImportReviewBody) {
    return run(() => this.history.review(ctx, id, body));
  }
}
