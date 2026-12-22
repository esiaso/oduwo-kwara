import { Controller, Get, Global, Module, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';
import { FINANCE_VIEWERS } from '../common/actor.js';
import { Roles } from '../common/decorators.js';
import { ChargesService } from './charges.service.js';
import { FundsService } from './funds.service.js';

export class LedgerQuery {
  @Type(() => Number) @IsInt() @Min(1) page: number = 1;
}

@ApiTags('funds')
@Controller('funds')
@Roles(...FINANCE_VIEWERS)
export class FundsController {
  constructor(private readonly funds: FundsService) {}

  @Get()
  list() {
    return this.funds.balances();
  }

  @Get(':id/ledger')
  ledger(@Param('id', ParseUUIDPipe) id: string, @Query() query: LedgerQuery) {
    return this.funds.ledger(id, query.page);
  }
}

@Global()
@Module({
  controllers: [FundsController],
  providers: [FundsService, ChargesService],
  exports: [FundsService, ChargesService],
})
export class MoneyModule {}
