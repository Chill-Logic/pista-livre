-- "modo cliente": quem é da equipe testa o Estagiário pelo próprio WhatsApp.
ALTER TABLE "users" ADD COLUMN "whatsappCustomerModeUntil" TIMESTAMP(3);
