import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { Prisma } from '../generated/prisma/client.js';

const DATABASE_RULES: Record<string, string> = {
  relationship_loop: 'This would make someone their own ancestor.',
  too_many_biological_parents: 'This person already has two biological parents.',
  same_gender_biological_parents: 'This person already has a biological parent of that gender.',
  marriage_does_not_include_parent: 'That marriage does not include this parent.',
  not_own_parent: 'A person cannot be their own parent.',
  two_different_people: 'A person cannot be married to themselves.',
  end_not_before_start: 'The end date cannot be before the start date.',
  one_open_marriage_per_pair: 'These two people already have an open marriage.',
  split_must_equal_payment: 'The parts do not add up to the amount paid.',
  posted_record_is_permanent: 'This has already been posted, so it cannot be changed. Reverse it instead.',
  payment_reference_used: 'That transaction code has already been recorded.',
  one_opening_balance: 'This fund already has an opening balance.',
  one_exemption: 'This member is already excused for that year.',
  one_reversal_per: 'A reversal of this has already been asked for.',
  two_different_funds: 'Choose two different funds.',
  not_own_request: 'You cannot approve something you asked for yourself.',
  not_enough_approvals: 'This does not have enough approvals yet.',
  one_bursary_per_year: 'There is already an application for this student and year.',
  only_one_appeal: 'Only one appeal is allowed.',
  award_is_permanent: 'This award has been agreed, so it cannot be changed.',
  bursary_not_payable: 'This bursary cannot be paid now.',
  more_than_awarded: 'That is more than is left of the award.',
  support_needs_active_member: 'Only active members can receive support, and this membership is not active.',
  case_is_closed: 'This case is closed.',
  one_open_need: 'That need is already recorded for this member.',
  one_check_in_plan: 'Someone is already checking on this member for that reason.',
  fund_would_be_overspent: 'The fund does not hold enough money for this.',
  death_not_before_birth: 'The date of death cannot be before the date of birth.',
};

/** The plain message for a rule the database refused, or null if it was something else. */
export function databaseRuleMessage(error: unknown): string | null {
  if (!(error instanceof Error) || error instanceof HttpException) return null;
  const text = `${error.message} ${JSON.stringify(error)}`;
  return Object.entries(DATABASE_RULES).find(([rule]) => text.includes(rule))?.[1] ?? null;
}

/** Turns every failure into one plain message, and never shows internal details. */
@Catch()
export class ErrorsFilter implements ExceptionFilter {
  private readonly log = new Logger('Errors');

  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const { status, message, extra } = this.describe(error);
    if (response.headersSent) return response.end();
    response.status(status).json({ message, ...extra });
  }

  private describe(error: unknown): { status: number; message: string; extra?: object } {
    if (error instanceof HttpException) {
      const body = error.getResponse();
      if (typeof body === 'string') return { status: error.getStatus(), message: body };
      const { message, statusCode, error: _name, ...extra } = body as Record<string, unknown>;
      return {
        status: error.getStatus(),
        message: Array.isArray(message) ? message.join('. ') : String(message ?? error.message),
        extra,
      };
    }
    const rule = databaseRuleMessage(error);
    if (rule) return { status: 409, message: rule };
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2025') return { status: 404, message: 'That record no longer exists.' };
      if (error.code === 'P2002') return { status: 409, message: 'That record already exists.' };
      if (error.code === 'P2003') return { status: 409, message: 'Other records depend on this one.' };
    }
    this.log.error(error instanceof Error ? error.stack : error);
    return { status: 500, message: 'Something went wrong on our side. Nothing was saved. Please try again.' };
  }
}
