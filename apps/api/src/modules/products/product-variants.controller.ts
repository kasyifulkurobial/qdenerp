import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { CurrentUser, type AuthenticatedRequestUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';
import { moduleActor } from '../../core/modules/module-active.guard';
import { ProductVariantsService } from './product-variants.service';
import {
  AttributeDto,
  AttributeValueDto,
  CreateTemplateDto,
  GenerateVariantsDto,
  UpdateAttributeDto,
  UpdateAttributeValueDto,
  UpdateTemplateDto,
} from './dto/product-variants.dto';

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

  @Patch('attributes/:id')
  @RequirePermissions('products.update')
  updateAttribute(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: UpdateAttributeDto) {
    return this.variants.updateAttribute(moduleActor(user), id, dto);
  }

  @Delete('attributes/:id')
  @RequirePermissions('products.archive')
  deleteAttribute(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.variants.deleteAttribute(moduleActor(user), id);
  }

  @Post('attributes/:id/values')
  @RequirePermissions('products.create')
  addValue(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: AttributeValueDto) {
    return this.variants.addValue(moduleActor(user), id, dto);
  }

  @Patch('attributes/:id/values/:valueId')
  @RequirePermissions('products.update')
  updateValue(
    @CurrentUser() user: AuthenticatedRequestUser,
    @Param('id', uuid) id: string,
    @Param('valueId', uuid) valueId: string,
    @Body() dto: UpdateAttributeValueDto,
  ) {
    return this.variants.updateValue(moduleActor(user), id, valueId, dto);
  }

  @Delete('attributes/:id/values/:valueId')
  @RequirePermissions('products.archive')
  deleteValue(
    @CurrentUser() user: AuthenticatedRequestUser,
    @Param('id', uuid) id: string,
    @Param('valueId', uuid) valueId: string,
  ) {
    return this.variants.deleteValue(moduleActor(user), id, valueId);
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

  @Patch('templates/:id')
  @RequirePermissions('products.update')
  updateTemplate(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: UpdateTemplateDto) {
    return this.variants.updateTemplate(moduleActor(user), id, dto);
  }

  @Delete('templates/:id')
  @RequirePermissions('products.archive')
  deleteTemplate(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.variants.deleteTemplate(moduleActor(user), id);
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
