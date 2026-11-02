-- Add The Muse as a job source, and create its (paused) connection so it shows up under API connections.
alter table api_connections drop constraint if exists api_connections_provider_check;
alter table api_connections add constraint api_connections_provider_check
  check (provider in ('usajobs', 'themuse', 'greenhouse', 'lever', 'custom_json'));

alter table jobs drop constraint if exists jobs_source_check;
alter table jobs add constraint jobs_source_check
  check (source in ('usajobs', 'themuse', 'greenhouse', 'lever', 'custom_json', 'employer', 'sample'));

insert into api_connections (name, provider, config, status, schedule_minutes)
select 'The Muse: internships and entry-level jobs', 'themuse',
       '{"levels": ["Internship", "Entry Level"], "locations": "", "categories": "", "usOnly": true, "maxPages": 10, "maxAgeDays": 120}'::jsonb,
       'paused', 720
 where not exists (select 1 from api_connections where provider = 'themuse' and company_id is null);
