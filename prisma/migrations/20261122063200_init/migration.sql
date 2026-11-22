-- CreateTable
CREATE TABLE "AppSetting" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'default',
    "ollamaModel" TEXT NOT NULL DEFAULT 'llama3.2:3b',
    "ollamaBaseUrl" TEXT NOT NULL DEFAULT 'http://127.0.0.1:11434',
    "whisperModelPath" TEXT NOT NULL DEFAULT '',
    "whisperBinaryPath" TEXT NOT NULL DEFAULT '',
    "whisperThreads" INTEGER NOT NULL DEFAULT 4,
    "ffmpegCrf" INTEGER NOT NULL DEFAULT 23,
    "ffmpegPreset" TEXT NOT NULL DEFAULT 'veryfast',
    "videoEncoder" TEXT NOT NULL DEFAULT 'auto',
    "cropMode" TEXT NOT NULL DEFAULT 'blur',
    "maxFfmpegConcurrency" INTEGER NOT NULL DEFAULT 1,
    "storageDir" TEXT NOT NULL DEFAULT '',
    "deleteSourcesAfterSuccess" BOOLEAN NOT NULL DEFAULT false,
    "diskWarnThresholdGb" INTEGER NOT NULL DEFAULT 10,
    "clipsPerVideo" INTEGER NOT NULL DEFAULT 5,
    "minDurationSec" INTEGER NOT NULL DEFAULT 20,
    "maxDurationSec" INTEGER NOT NULL DEFAULT 45,
    "subtitlesEnabled" BOOLEAN NOT NULL DEFAULT true,
    "autoMetadata" BOOLEAN NOT NULL DEFAULT true,
    "publishFrequency" TEXT NOT NULL DEFAULT 'manual',
    "scheduleTime" TEXT NOT NULL DEFAULT '18:00',
    "defaultPrivacy" TEXT NOT NULL DEFAULT 'private',
    "manualReview" BOOLEAN NOT NULL DEFAULT true,
    "allowUnattendedPublic" BOOLEAN NOT NULL DEFAULT false,
    "unattendedPublicConfirmedAt" DATETIME,
    "hasConfirmedFirstPublic" BOOLEAN NOT NULL DEFAULT false,
    "googleClientId" TEXT NOT NULL DEFAULT '',
    "googleClientSecretEnc" TEXT NOT NULL DEFAULT '',
    "youtubeChannelId" TEXT NOT NULL DEFAULT '',
    "youtubeChannelTitle" TEXT NOT NULL DEFAULT '',
    "youtubeCategoryId" TEXT NOT NULL DEFAULT '20',
    "quotaUnitsUsed" INTEGER NOT NULL DEFAULT 0,
    "quotaDay" TEXT NOT NULL DEFAULT '',
    "quotaLimit" INTEGER NOT NULL DEFAULT 10000,
    "lastAutoPublishDay" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "OauthToken" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'default',
    "accessTokenEnc" TEXT NOT NULL,
    "refreshTokenEnc" TEXT NOT NULL DEFAULT '',
    "expiryEpochMs" TEXT NOT NULL DEFAULT '0',
    "scope" TEXT NOT NULL DEFAULT '',
    "tokenType" TEXT NOT NULL DEFAULT 'Bearer',
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "SourceVideo" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL DEFAULT 'Untitled',
    "sourceType" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL DEFAULT '',
    "localPath" TEXT NOT NULL,
    "durationSec" REAL NOT NULL DEFAULT 0,
    "width" INTEGER NOT NULL DEFAULT 0,
    "height" INTEGER NOT NULL DEFAULT 0,
    "permissionConfirmed" BOOLEAN NOT NULL,
    "permissionText" TEXT NOT NULL,
    "permissionConfirmedAt" DATETIME NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'imported',
    "error" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Transcript" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sourceVideoId" TEXT NOT NULL,
    "segmentsJson" TEXT NOT NULL,
    "text" TEXT NOT NULL DEFAULT '',
    "engine" TEXT NOT NULL DEFAULT 'whisper.cpp',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Transcript_sourceVideoId_fkey" FOREIGN KEY ("sourceVideoId") REFERENCES "SourceVideo" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Clip" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sourceVideoId" TEXT NOT NULL,
    "startSec" REAL NOT NULL,
    "endSec" REAL NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "hashtagsJson" TEXT NOT NULL DEFAULT '[]',
    "confidence" REAL NOT NULL DEFAULT 0,
    "scoreJson" TEXT NOT NULL DEFAULT '{}',
    "reason" TEXT NOT NULL DEFAULT '',
    "engine" TEXT NOT NULL DEFAULT 'ollama',
    "outputPath" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'candidate',
    "error" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Clip_sourceVideoId_fkey" FOREIGN KEY ("sourceVideoId") REFERENCES "SourceVideo" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Job" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "payloadJson" TEXT NOT NULL DEFAULT '{}',
    "resultJson" TEXT NOT NULL DEFAULT '',
    "error" TEXT NOT NULL DEFAULT '',
    "progress" INTEGER NOT NULL DEFAULT 0,
    "message" TEXT NOT NULL DEFAULT '',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "nextRunAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" DATETIME,
    "lockToken" TEXT NOT NULL DEFAULT '',
    "sourceVideoId" TEXT,
    "clipId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Job_sourceVideoId_fkey" FOREIGN KEY ("sourceVideoId") REFERENCES "SourceVideo" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Job_clipId_fkey" FOREIGN KEY ("clipId") REFERENCES "Clip" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Upload" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "clipId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "youtubeVideoId" TEXT NOT NULL DEFAULT '',
    "privacy" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "tagsJson" TEXT NOT NULL DEFAULT '[]',
    "scheduledAt" DATETIME,
    "publishAt" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "error" TEXT NOT NULL DEFAULT '',
    "quotaUnits" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Upload_clipId_fkey" FOREIGN KEY ("clipId") REFERENCES "Clip" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "Transcript_sourceVideoId_key" ON "Transcript"("sourceVideoId");

-- CreateIndex
CREATE INDEX "Clip_sourceVideoId_idx" ON "Clip"("sourceVideoId");

-- CreateIndex
CREATE INDEX "Clip_status_idx" ON "Clip"("status");

-- CreateIndex
CREATE INDEX "Job_status_nextRunAt_idx" ON "Job"("status", "nextRunAt");

-- CreateIndex
CREATE INDEX "Job_sourceVideoId_idx" ON "Job"("sourceVideoId");

-- CreateIndex
CREATE UNIQUE INDEX "Upload_idempotencyKey_key" ON "Upload"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Upload_clipId_idx" ON "Upload"("clipId");

-- CreateIndex
CREATE INDEX "Upload_status_scheduledAt_idx" ON "Upload"("status", "scheduledAt");

