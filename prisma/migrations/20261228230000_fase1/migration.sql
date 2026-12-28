-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "nox";

-- CreateTable
CREATE TABLE "nox"."GuildConfig" (
    "guildId" TEXT NOT NULL,
    "unverifiedKick" BOOLEAN NOT NULL DEFAULT false,
    "kickEnabledAt" TIMESTAMP(3),
    "setupAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GuildConfig_pkey" PRIMARY KEY ("guildId")
);

-- CreateTable
CREATE TABLE "nox"."Resource" (
    "guildId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "discordId" TEXT NOT NULL,
    "hash" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Resource_pkey" PRIMARY KEY ("guildId","key")
);

-- CreateTable
CREATE TABLE "nox"."Member" (
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "captchaAnswer" TEXT,
    "lockedUntil" TIMESTAMP(3),
    "verifiedAt" TIMESTAMP(3),
    "reviewStatus" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Member_pkey" PRIMARY KEY ("guildId","userId")
);

-- CreateTable
CREATE TABLE "nox"."AuditLog" (
    "id" SERIAL NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT,
    "actorId" TEXT,
    "action" TEXT NOT NULL,
    "detail" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "nox"."AppState" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,

    CONSTRAINT "AppState_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "Member_userId_idx" ON "nox"."Member"("userId");

-- CreateIndex
CREATE INDEX "Member_reviewStatus_idx" ON "nox"."Member"("reviewStatus");

-- CreateIndex
CREATE INDEX "Member_createdAt_idx" ON "nox"."Member"("createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_guildId_createdAt_idx" ON "nox"."AuditLog"("guildId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_userId_idx" ON "nox"."AuditLog"("userId");

