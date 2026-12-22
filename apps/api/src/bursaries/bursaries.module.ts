import {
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
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { Actor } from '../common/actor.js';
import { CurrentActor, Roles } from '../common/decorators.js';
import { ContributionsModule } from '../contributions/contributions.module.js';
import { EducationModule } from '../education/education.module.js';
import { ExpensesModule } from '../expenses/expenses.module.js';
import { documentUpload, requireUpload, sendDocument } from '../files/send.js';
import { ReasonDto } from '../people/people.dto.js';
import { PeopleModule } from '../people/people.module.js';
import { ApplicationsService, type BursaryPaper } from './applications.service.js';
import {
  BursaryAppealDto,
  BursaryDecisionDto,
  BursaryDto,
  BursaryFieldsDto,
  BursaryQuery,
  CriterionDto,
  DisbursementDto,
  ScoresDto,
  StartQuery,
} from './bursaries.dto.js';
import { BursaryViewService } from './bursary-view.service.js';
import { PayoutsService } from './payouts.service.js';
import { ReviewService } from './review.service.js';

const paperPipe = new ParseEnumPipe({ 'fee-structure': 'fee-structure', 'report-card': 'report-card' });

@ApiTags('bursaries')
@Controller('bursaries')
export class BursariesController {
  constructor(
    private readonly applications: ApplicationsService,
    private readonly views: BursaryViewService,
    private readonly reviews: ReviewService,
    private readonly payouts: PayoutsService,
  ) {}

  @Get()
  list(@CurrentActor() actor: Actor, @Query() query: BursaryQuery) {
    return this.applications.list(actor, query);
  }

  // Applying -----------------------------------------------------------------

  @Get('students')
  myStudents(@CurrentActor() actor: Actor) {
    return this.applications.myStudents(actor);
  }

  @Get('start')
  start(@CurrentActor() actor: Actor, @Query() query: StartQuery) {
    return this.applications.start(actor, query.person, query.year);
  }

  @Post()
  create(@CurrentActor() actor: Actor, @Body() dto: BursaryDto) {
    return this.applications.create(actor, dto);
  }

  // The scoring guide --------------------------------------------------------

  @Get('criteria')
  @Roles('ADMIN', 'COMMITTEE', 'AUDITOR')
  criteria() {
    return this.reviews.criteria();
  }

  @Post('criteria')
  @Roles('ADMIN')
  @HttpCode(204)
  async addCriterion(@CurrentActor() actor: Actor, @Body() dto: CriterionDto) {
    await this.reviews.saveCriterion(actor, null, dto);
  }

  @Put('criteria/:id')
  @Roles('ADMIN')
  @HttpCode(204)
  async changeCriterion(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CriterionDto) {
    await this.reviews.saveCriterion(actor, id, dto);
  }

  // One application ----------------------------------------------------------

  @Get(':id')
  view(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.views.view(actor, id);
  }

  @Put(':id')
  @HttpCode(204)
  async update(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: BursaryFieldsDto) {
    await this.applications.update(actor, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  async discard(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    await this.applications.discard(actor, id);
  }

  @Post(':id/submit')
  @HttpCode(204)
  async submit(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    await this.applications.submit(actor, id);
  }

  @Post(':id/appeal')
  appeal(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: BursaryAppealDto) {
    return this.applications.appeal(actor, id, dto);
  }

  @Put(':id/papers/:paper')
  @HttpCode(204)
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(documentUpload('file'))
  async attach(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('paper', paperPipe) paper: BursaryPaper,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    await this.applications.attach(actor, id, paper, requireUpload(file, paper.replace('-', ' ')));
  }

  @Get(':id/papers/:paper')
  async paper(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('paper', paperPipe) paper: BursaryPaper,
    @Res() res: Response,
  ) {
    sendDocument(res, await this.views.paper(actor, id, paper), paper);
  }

  // Judging ------------------------------------------------------------------

  @Post(':id/review')
  @Roles('COMMITTEE')
  @HttpCode(204)
  async startReview(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    await this.reviews.start(actor, id);
  }

  @Put(':id/scores')
  @Roles('COMMITTEE')
  @HttpCode(204)
  async score(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ScoresDto) {
    await this.reviews.score(actor, id, dto);
  }

  @Post(':id/decision')
  @Roles('COMMITTEE')
  @HttpCode(204)
  async decide(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: BursaryDecisionDto) {
    await this.reviews.decide(actor, id, dto);
  }

  // Paying -------------------------------------------------------------------

  @Post(':id/payments')
  @Roles('TREASURER')
  @HttpCode(204)
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(documentUpload('proof'))
  async pay(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DisbursementDto,
    @UploadedFile() proof?: Express.Multer.File,
  ) {
    await this.payouts.pay(actor, id, dto, requireUpload(proof, 'proof of payment'));
  }

  @Get(':id/payments/:paymentId/proof')
  async proof(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
    @Res() res: Response,
  ) {
    await this.views.view(actor, id);
    sendDocument(res, await this.payouts.proof(id, paymentId), 'proof-of-payment');
  }

  @Post(':id/release')
  @Roles('TREASURER')
  @HttpCode(204)
  async release(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto) {
    await this.payouts.release(actor, id, dto.reason);
  }

  @Post(':id/confirm')
  @HttpCode(204)
  async confirm(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    await this.payouts.confirm(actor, id);
  }
}

@Module({
  imports: [PeopleModule, EducationModule, ExpensesModule, ContributionsModule],
  controllers: [BursariesController],
  providers: [ApplicationsService, ReviewService, PayoutsService, BursaryViewService],
  exports: [ApplicationsService, ReviewService, PayoutsService],
})
export class BursariesModule {}
