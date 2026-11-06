import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { CurrentUser, type AuthenticatedRequestUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';
import { ModuleActiveGuard, moduleActor } from '../../core/modules/module-active.guard';
import { RestaurantService } from './restaurant.service';
import { AreaDto, CancelRestaurantOrderDto, CreateOrderDto, OrderLinesDto, PayOrderDto, QueryRestaurantOrdersDto, SendToKitchenDto, MergeOrderDto, SplitOrderDto, TableDto, TicketStatusDto, TransferTableDto } from './dto/restaurant.dto';

export const RestaurantActiveGuard = ModuleActiveGuard('restaurant', 'Restaurant');
const uuid = new ParseUUIDPipe();
type User = AuthenticatedRequestUser;

@Controller('restaurant')
@UseGuards(AuthGuard, PermissionsGuard, RestaurantActiveGuard)
export class RestaurantController {
  constructor(private readonly restaurant: RestaurantService) {}

  @Get('areas')
  @RequirePermissions('restaurant.read')
  areas(@CurrentUser() user: User) {
    return this.restaurant.areas(moduleActor(user));
  }

  @Post('areas')
  @RequirePermissions('restaurant.config.manage')
  createArea(@CurrentUser() user: User, @Body() dto: AreaDto) {
    return this.restaurant.createArea(moduleActor(user), dto);
  }

  @Get('tables')
  @RequirePermissions('restaurant.read')
  tables(@CurrentUser() user: User) {
    return this.restaurant.tables(moduleActor(user));
  }

  @Post('tables')
  @RequirePermissions('restaurant.config.manage')
  createTable(@CurrentUser() user: User, @Body() dto: TableDto) {
    return this.restaurant.saveTable(moduleActor(user), null, dto);
  }

  @Put('tables/:id')
  @RequirePermissions('restaurant.config.manage')
  updateTable(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: TableDto) {
    return this.restaurant.saveTable(moduleActor(user), id, dto);
  }

  @Get('orders')
  @RequirePermissions('restaurant.read')
  list(@CurrentUser() user: User, @Query() q: QueryRestaurantOrdersDto) {
    return this.restaurant.list(moduleActor(user), q);
  }

  @Get('orders/:id')
  @RequirePermissions('restaurant.read')
  get(@CurrentUser() user: User, @Param('id', uuid) id: string) {
    return this.restaurant.get(moduleActor(user), id);
  }

  @Post('orders')
  @RequirePermissions('restaurant.orders.manage')
  create(@CurrentUser() user: User, @Body() dto: CreateOrderDto) {
    return this.restaurant.create(moduleActor(user), dto);
  }

  @Put('orders/:id/lines')
  @RequirePermissions('restaurant.orders.manage')
  setLines(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: OrderLinesDto) {
    return this.restaurant.setLines(moduleActor(user), id, dto);
  }

  @Post('orders/:id/send')
  @RequirePermissions('restaurant.orders.manage')
  send(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: SendToKitchenDto) {
    return this.restaurant.send(moduleActor(user), id, dto);
  }

  @Post('orders/:id/transfer')
  @RequirePermissions('restaurant.orders.manage')
  transfer(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: TransferTableDto) {
    return this.restaurant.transferTable(moduleActor(user), id, dto);
  }

  @Post('orders/:id/split')
  @RequirePermissions('restaurant.orders.manage')
  split(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: SplitOrderDto) {
    return this.restaurant.split(moduleActor(user), id, dto);
  }

  @Post('orders/:id/merge')
  @RequirePermissions('restaurant.orders.manage')
  merge(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: MergeOrderDto) {
    return this.restaurant.merge(moduleActor(user), id, dto);
  }

  @Post('orders/:id/pay')
  @RequirePermissions('restaurant.orders.manage')
  pay(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: PayOrderDto) {
    return this.restaurant.pay(moduleActor(user), id, dto);
  }

  @Post('orders/:id/settle')
  @RequirePermissions('restaurant.orders.manage')
  settle(@CurrentUser() user: User, @Param('id', uuid) id: string) {
    return this.restaurant.settle(moduleActor(user), id);
  }

  @Post('orders/:id/cancel')
  @RequirePermissions('restaurant.orders.manage')
  cancel(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: CancelRestaurantOrderDto) {
    return this.restaurant.cancel(moduleActor(user), id, dto);
  }

  @Get('kitchen')
  @RequirePermissions('restaurant.read')
  kitchen(@CurrentUser() user: User) {
    return this.restaurant.kitchen(moduleActor(user));
  }

  @Post('tickets/:id/status')
  @RequirePermissions('restaurant.kitchen')
  ticketStatus(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: TicketStatusDto) {
    return this.restaurant.setTicketStatus(moduleActor(user), id, dto);
  }

  @Get('integrations/pos-orders/:id')
  @RequirePermissions('restaurant.read')
  forPosOrder(@CurrentUser() user: User, @Param('id', uuid) id: string) {
    return this.restaurant.forPosOrder(moduleActor(user), id);
  }
}
