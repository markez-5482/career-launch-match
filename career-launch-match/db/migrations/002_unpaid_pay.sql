-- Allow "unpaid" as a pay period (USAJOBS "Without Compensation" internships and volunteer roles)
alter table jobs drop constraint if exists jobs_pay_period_check;
alter table jobs add constraint jobs_pay_period_check check (pay_period in ('hour', 'week', 'month', 'year', 'unpaid'));
