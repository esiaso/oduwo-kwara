import { REQUEST_KINDS, type RequestKind } from '@family/shared';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Module,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { type Actor, FINANCE_VIEWERS } from '../common/actor.js';
import { CurrentActor, Roles } from '../common/decorators.js';
import { PeopleModule } from '../people/people.module.js';
import { BudgetsService } from './budgets.service.js';
import {
  BudgetDto,
  BudgetQuery,
  CategoryDto,
  DecisionDto,
  ExpenseDto,
  ExpenseQuery,
  PayExpenseDto,
  ReversalDto,
  TransferDto,
} from './expenses.dto.js';
import { ExpensesService } from './expenses.service.js';
import { RequestsService } from './requests.service.js';

@ApiTags('expenses')
@Controller('expenses')
@Roles(...FINANCE_VIEWERS)
export class ExpensesController {
  constructor(private readonly expenses: ExpensesService) {}

  @Get()
  list(@Query() query: ExpenseQuery) {
    return this.expenses.list(query);
  }

  @Post()
  @Roles('TREASURER')
  create(@CurrentActor() actor: Actor, @Body() dto: ExpenseDto) {
    return this.expenses.create(actor, dto);
  }

  @Get(':id')
  view(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.expenses.view(actor, id);
  }

  @Put(':id')
  @Roles('TREASURER')
  @HttpCode(204)
  async update(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ExpenseDto) {
    await this.expenses.update(actor, id, dto);
  }

  @Delete(':id')
  @Roles('TREASURER')
  @HttpCode(204)
  async discard(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    await this.expenses.discard(actor, id);
  }

  @Post(':id/submit')
  @Roles('TREASURER')
  @HttpCode(204)
  async submit(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    await this.expenses.submit(actor, id);
  }

  @Post(':id/pay')
  @Roles('TREASURER')
  @HttpCode(204)
  async pay(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: PayExpenseDto) {
    await this.expenses.pay(actor, id, dto);
  }

  @Put(':id/receipt')
  @Roles('TREASURER')
  @HttpCode(204)
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('receipt', { limits: { fileSize: 8 * 1024 * 1024, files: 1 } }))
  async attach(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() receipt?: Express.Multer.File,
  ) {
    if (!receipt) throw new BadRequestException('Choose a photo or PDF of the receipt');
    await this.expenses.attachReceipt(actor, id, receipt.buffer);
  }

  @Get(':id/receipt')
  async receipt(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const { mimeType, stream } = await this.expenses.receipt(id);
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Cache-Control', 'private, no-store');
    // A PDF from outside is downloaded, never opened inside this site.
    if (mimeType === 'application/pdf') res.setHeader('Content-Disposition', 'attachment; filename="receipt.pdf"');
    stream.on('error', () => res.headersSent || res.status(404).end()).pipe(res);
  }
}

@ApiTags('approvals')
@Controller('requests')
@Roles(...FINANCE_VIEWERS)
export class RequestsController {
  constructor(private readonly requests: RequestsService) {}

  @Get('waiting')
  @Roles('COMMITTEE')
  waiting(@CurrentActor() actor: Actor) {
    return this.requests.waiting(actor);
  }

  @Get('moves')
  moves(@CurrentActor() actor: Actor) {
    return this.requests.moves(actor);
  }

  @Post('transfers')
  @Roles('TREASURER')
  @HttpCode(204)
  async transfer(@CurrentActor() actor: Actor, @Body() dto: TransferDto) {
    await this.requests.requestTransfer(actor, dto);
  }

  @Post('reversals')
  @Roles('TREASURER')
  @HttpCode(204)
  async reversal(@CurrentActor() actor: Actor, @Body() dto: ReversalDto) {
    await this.requests.requestReversal(actor, dto);
  }

  @Post(':kind/:id/decision')
  @Roles('COMMITTEE')
  @HttpCode(204)
  async decide(
    @CurrentActor() actor: Actor,
    @Param('kind', new ParseEnumPipe(Object.fromEntries(REQUEST_KINDS.map((kind) => [kind, kind])))) kind: RequestKind,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DecisionDto,
  ) {
    await this.requests.decide(actor, kind, id, dto);
  }
}

@ApiTags('budgets')
@Controller('budgets')
@Roles(...FINANCE_VIEWERS)
export class BudgetsController {
  constructor(private readonly budgets: BudgetsService) {}

  @Get()
  year(@Query() query: BudgetQuery) {
    return this.budgets.year(query.year);
  }

  @Put()
  @Roles('TREASURER')
  @HttpCode(204)
  async set(@CurrentActor() actor: Actor, @Body() dto: BudgetDto) {
    await this.budgets.set(actor, dto);
  }

  @Get('categories')
  categories() {
    return this.budgets.categories();
  }

  @Post('categories')
  @Roles('TREASURER')
  @HttpCode(204)
  async addCategory(@CurrentActor() actor: Actor, @Body() dto: CategoryDto) {
    await this.budgets.saveCategory(actor, null, dto);
  }

  @Put('categories/:id')
  @Roles('TREASURER')
  @HttpCode(204)
  async changeCategory(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CategoryDto) {
    await this.budgets.saveCategory(actor, id, dto);
  }
}

@Module({
  imports: [PeopleModule],
  controllers: [ExpensesController, RequestsController, BudgetsController],
  providers: [ExpensesService, RequestsService, BudgetsService],
  exports: [ExpensesService, RequestsService, BudgetsService],
})
export class ExpensesModule {}
