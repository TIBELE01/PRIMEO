-- Articles et communiqués de presse (Espace presse de la vitrine)
CREATE TABLE "press_articles" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "category" TEXT,
    "excerpt" TEXT,
    "contentHtml" TEXT NOT NULL,
    "coverImageUrl" TEXT,
    "coverPublicId" TEXT,
    "publishedAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'draft',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "press_articles_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "press_articles_slug_key" ON "press_articles"("slug");
CREATE INDEX "press_articles_status_publishedAt_idx" ON "press_articles"("status", "publishedAt");

-- Même règle que les autres tables : pas d'accès via l'API REST publique de Supabase
ALTER TABLE "press_articles" ENABLE ROW LEVEL SECURITY;
