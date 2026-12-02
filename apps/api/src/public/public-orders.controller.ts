import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  createOrderDtoSchema,
  orderDetailsQuerySchema,
  ticketTypesQuerySchema,
  type CreateOrderDto,
  type OrderDetailsQuery,
  type TicketTypesQuery,
} from '@yo-te-invito/shared';
import { OptionalJwtOrDevAuthGuard } from '../auth/optional-jwt-or-dev-auth.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { PublicOrdersService } from './public-orders.service';

@Controller('public/orders')
export class PublicOrdersController {
  constructor(private readonly service: PublicOrdersService) {}

  /**
   * Guest or authenticated checkout. The buyer identity comes ONLY from the verified token
   * (`OptionalJwtOrDevAuthGuard`); a client-supplied `buyerUserId` is never trusted.
   * Checkout de invitado o autenticado. La identidad sale solo del token verificado; el `buyerUserId` del body no se confía.
   */
  @Post()
  @UseGuards(OptionalJwtOrDevAuthGuard)
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Query(new ZodValidationPipe(ticketTypesQuerySchema)) query: TicketTypesQuery,
    @Body(new ZodValidationPipe(createOrderDtoSchema)) body: CreateOrderDto,
    @Req() req: { user?: { id: string; tenantId: string; role: string } },
  ) {
    return this.service.create(query.tenantId, body, req.user ?? null);
  }

  @Get(':orderId')
  async get(
    @Param('orderId') orderId: string,
    @Query(new ZodValidationPipe(orderDetailsQuerySchema)) query: OrderDetailsQuery,
  ) {
    return this.service.getById(orderId, query.tenantId);
  }
}
