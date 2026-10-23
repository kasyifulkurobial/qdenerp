import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { CurrentUser, type AuthenticatedRequestUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';
import { moduleActor } from '../../core/modules/module-active.guard';
import { ProductVariantsService } from './product-variants.service';
import { AttributeDto, AttributeValueDto, CreateTemplateDto, GenerateVariantsDto } from './dto/product-variants.dto';

const uuid = new ParseUUIDPipe();

/** Own prefix (like `product-categories`) so it never collides with `products/:id`. */
@Controller('product-variants')
@UseGuards(AuthGuard, PermissionsGuard)
export class ProductVariantsController {
  constructor(private readonly variants: ProductVariantsService) {}

  @Get('attributes')
  @RequirePermissions('products.read')
  attributes(@CurrentUser() user: AuthenticatedRequestUser) {
    return this.variants.attributes(moduleActor(user));
  }

  @Post('attributes')
  @RequirePermissions('products.create')
  createAttribute(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: AttributeDto) {
    return this.variants.createAttribute(moduleActor(user), dto);
  }

  @Post('attributes/:id/values')
  @RequirePermissions('products.create')
  addValue(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: AttributeValueDto) {
    return this.variants.addValue(moduleActor(user), id, dto);
  }

  @Get('templates')
  @RequirePermissions('products.read')
  templates(@CurrentUser() user: AuthenticatedRequestUser, @Query('search') search?: string) {
    return this.variants.templates(moduleActor(user), typeof search === 'string' ? search.slice(0, 100) : undefined);
  }

  @Get('templates/:id')
  @RequirePermissions('products.read')
  template(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.variants.template(moduleActor(user), id);
  }

  @Post('templates')
  @RequirePermissions('products.create')
  createTemplate(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateTemplateDto) {
    return this.variants.createTemplate(moduleActor(user), dto);
  }

  @Post('templates/:id/variants')
  @RequirePermissions('products.create')
  generate(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: GenerateVariantsDto) {
    return this.variants.generateVariants(moduleActor(user), id, dto);
  }

  @Get('products/:id')
  @RequirePermissions('products.read')
  variantInfo(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.variants.variantInfo(moduleActor(user), id);
  }
}
