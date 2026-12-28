-- CreateTable
CREATE TABLE "users" (
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tiktokProfile" TEXT,
    "joinedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("guildId","userId")
);

-- CreateTable
CREATE TABLE "server_settings" (
    "guildId" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "securityLevel" TEXT NOT NULL DEFAULT 'NORMAL',
    "securitySince" TIMESTAMP(3),
    "installedAt" TIMESTAMP(3),
    "lastSyncAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "server_settings_pkey" PRIMARY KEY ("guildId")
);

-- CreateTable
CREATE TABLE "roles_config" (
    "guildId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "createdByBot" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "roles_config_pkey" PRIMARY KEY ("guildId","key")
);

-- CreateTable
CREATE TABLE "channels_config" (
    "guildId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "createdByBot" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "channels_config_pkey" PRIMARY KEY ("guildId","key")
);

-- CreateTable
CREATE TABLE "promotions" (
    "id" SERIAL NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "videoKey" TEXT NOT NULL,
    "activeKey" TEXT,
    "type" TEXT NOT NULL DEFAULT 'NORMAL',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "channelId" TEXT,
    "messageId" TEXT,
    "authorizedById" TEXT,
    "publishedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promotions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promotion_history" (
    "id" SERIAL NOT NULL,
    "promotionId" INTEGER NOT NULL,
    "action" TEXT NOT NULL,
    "actorId" TEXT,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promotion_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promotion_cooldowns" (
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "lastSubmitted" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "promotion_cooldowns_pkey" PRIMARY KEY ("guildId","userId")
);

-- CreateTable
CREATE TABLE "boosters" (
    "id" SERIAL NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "activeKey" TEXT,

    CONSTRAINT "boosters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booster_benefits" (
    "guildId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "value" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "booster_benefits_pkey" PRIMARY KEY ("guildId","key")
);

-- CreateTable
CREATE TABLE "booster_claims" (
    "id" SERIAL NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "benefit" TEXT NOT NULL,
    "promotionId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booster_claims_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tickets" (
    "id" SERIAL NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "channelId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "priority" BOOLEAN NOT NULL DEFAULT false,
    "openKey" TEXT,
    "claimedById" TEXT,
    "closedById" TEXT,
    "closeReason" TEXT,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ticket_messages" (
    "messageId" TEXT NOT NULL,
    "ticketId" INTEGER NOT NULL,
    "authorId" TEXT NOT NULL,
    "authorTag" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ticket_messages_pkey" PRIMARY KEY ("messageId")
);

-- CreateTable
CREATE TABLE "ticket_transcripts" (
    "id" SERIAL NOT NULL,
    "ticketId" INTEGER NOT NULL,
    "createdBy" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ticket_transcripts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "points_history" (
    "id" SERIAL NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'APPROVED',
    "note" TEXT,
    "weekKey" TEXT NOT NULL,
    "sourceKey" TEXT,
    "reversalOfId" INTEGER,
    "reviewerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "points_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "weekly_rankings" (
    "guildId" TEXT NOT NULL,
    "weekKey" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "points" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "weekly_rankings_pkey" PRIMARY KEY ("guildId","weekKey","userId")
);

-- CreateTable
CREATE TABLE "weekly_winners" (
    "id" SERIAL NOT NULL,
    "guildId" TEXT NOT NULL,
    "weekKey" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL,
    "userId" TEXT NOT NULL,
    "points" INTEGER NOT NULL,
    "tiedIds" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "weekly_winners_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rewards" (
    "id" SERIAL NOT NULL,
    "guildId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "description" TEXT NOT NULL,

    CONSTRAINT "rewards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reward_claims" (
    "id" SERIAL NOT NULL,
    "guildId" TEXT NOT NULL,
    "rewardId" INTEGER NOT NULL,
    "winnerId" INTEGER NOT NULL,
    "userId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "claimedAt" TIMESTAMP(3),
    "promotionId" INTEGER,
    "notifiedAt" TIMESTAMP(3),

    CONSTRAINT "reward_claims_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_events" (
    "id" SERIAL NOT NULL,
    "guildId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "userId" TEXT,
    "detail" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "refId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "security_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" SERIAL NOT NULL,
    "guildId" TEXT NOT NULL,
    "actorId" TEXT,
    "action" TEXT NOT NULL,
    "result" TEXT NOT NULL DEFAULT 'OK',
    "resource" TEXT,
    "context" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integrations" (
    "guildId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "selected" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "integrations_pkey" PRIMARY KEY ("guildId","key")
);

-- CreateTable
CREATE TABLE "scheduled_jobs" (
    "name" TEXT NOT NULL,
    "nextRunAt" TIMESTAMP(3) NOT NULL,
    "lockedUntil" TIMESTAMP(3),
    "lastRunAt" TIMESTAMP(3),
    "lastError" TEXT,

    CONSTRAINT "scheduled_jobs_pkey" PRIMARY KEY ("name")
);

-- CreateTable
CREATE TABLE "panel_messages" (
    "guildId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,

    CONSTRAINT "panel_messages_pkey" PRIMARY KEY ("guildId","key")
);

-- CreateTable
CREATE TABLE "tutorial_settings" (
    "guildId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tutorial_settings_pkey" PRIMARY KEY ("guildId","key")
);

-- CreateTable
CREATE TABLE "announcement_history" (
    "id" SERIAL NOT NULL,
    "guildId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "channelKey" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "mention" TEXT NOT NULL DEFAULT 'NONE',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "authorId" TEXT NOT NULL,
    "approvedById" TEXT,
    "messageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),

    CONSTRAINT "announcement_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "promotions_guildId_userId_createdAt_idx" ON "promotions"("guildId", "userId", "createdAt");

-- CreateIndex
CREATE INDEX "promotions_guildId_status_idx" ON "promotions"("guildId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "promotions_guildId_activeKey_key" ON "promotions"("guildId", "activeKey");

-- CreateIndex
CREATE INDEX "promotion_history_promotionId_idx" ON "promotion_history"("promotionId");

-- CreateIndex
CREATE INDEX "boosters_guildId_userId_idx" ON "boosters"("guildId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "boosters_guildId_activeKey_key" ON "boosters"("guildId", "activeKey");

-- CreateIndex
CREATE INDEX "booster_claims_guildId_userId_benefit_createdAt_idx" ON "booster_claims"("guildId", "userId", "benefit", "createdAt");

-- CreateIndex
CREATE INDEX "tickets_guildId_status_idx" ON "tickets"("guildId", "status");

-- CreateIndex
CREATE INDEX "tickets_channelId_idx" ON "tickets"("channelId");

-- CreateIndex
CREATE UNIQUE INDEX "tickets_guildId_openKey_key" ON "tickets"("guildId", "openKey");

-- CreateIndex
CREATE INDEX "ticket_messages_ticketId_createdAt_idx" ON "ticket_messages"("ticketId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "points_history_reversalOfId_key" ON "points_history"("reversalOfId");

-- CreateIndex
CREATE INDEX "points_history_guildId_weekKey_status_idx" ON "points_history"("guildId", "weekKey", "status");

-- CreateIndex
CREATE INDEX "points_history_guildId_userId_idx" ON "points_history"("guildId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "points_history_guildId_sourceKey_key" ON "points_history"("guildId", "sourceKey");

-- CreateIndex
CREATE UNIQUE INDEX "weekly_winners_guildId_weekKey_attempt_key" ON "weekly_winners"("guildId", "weekKey", "attempt");

-- CreateIndex
CREATE UNIQUE INDEX "rewards_guildId_key_key" ON "rewards"("guildId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "reward_claims_winnerId_key" ON "reward_claims"("winnerId");

-- CreateIndex
CREATE INDEX "reward_claims_status_expiresAt_idx" ON "reward_claims"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "security_events_guildId_createdAt_idx" ON "security_events"("guildId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_guildId_createdAt_idx" ON "audit_logs"("guildId", "createdAt");

-- CreateIndex
CREATE INDEX "announcement_history_guildId_status_publishedAt_idx" ON "announcement_history"("guildId", "status", "publishedAt");

-- AddForeignKey
ALTER TABLE "promotion_history" ADD CONSTRAINT "promotion_history_promotionId_fkey" FOREIGN KEY ("promotionId") REFERENCES "promotions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_messages" ADD CONSTRAINT "ticket_messages_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "tickets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_transcripts" ADD CONSTRAINT "ticket_transcripts_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "tickets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reward_claims" ADD CONSTRAINT "reward_claims_rewardId_fkey" FOREIGN KEY ("rewardId") REFERENCES "rewards"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reward_claims" ADD CONSTRAINT "reward_claims_winnerId_fkey" FOREIGN KEY ("winnerId") REFERENCES "weekly_winners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
