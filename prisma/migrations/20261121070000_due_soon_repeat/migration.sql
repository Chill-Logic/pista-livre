-- "Vence em breve": começar X dias antes e repetir de Z em Z dias até vencer
-- (null = um aviso só, nos X dias).
ALTER TABLE "notification_config" ADD COLUMN "dueSoonMonthlyEvery" INTEGER;
ALTER TABLE "notification_config" ADD COLUMN "dueSoonWeeklyEvery" INTEGER;
