begin;

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select cron.schedule(
  'emperium-movie-gacha-notices',
  '* * * * *',
  $job$
    select net.http_post(
      url := rtrim(project.decrypted_secret, '/') || '/functions/v1/notify-movie-gacha',
      headers := jsonb_build_object('Authorization', 'Bearer ' || worker.decrypted_secret),
      timeout_milliseconds := 55000
    )
    from vault.decrypted_secrets project
    cross join vault.decrypted_secrets worker
    where project.name = 'MOVIE_GACHA_PROJECT_URL' and worker.name = 'MOVIE_GACHA_JOB_KEY';
  $job$
);

commit;
