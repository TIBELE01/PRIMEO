// Articles et communiqués de presse — page « Espace presse » de la vitrine.
// Publics : articles publiés, du plus récent au plus ancien. Admin : CRUD, statut, couverture.
import { prisma } from '../../database/prisma.service';
import { HttpError } from '../../common/handlers/http-error.handler';
import { uploadToCloudinary, deleteFromCloudinary } from '../../common/utils/s3-client';
import { cloudinaryPaths } from '../../config/cloudinary-paths';

export type PressStatus = 'draft' | 'published';

export interface PressInput {
  title?: string;
  slug?: string;
  category?: string | null;
  excerpt?: string | null;
  contentHtml?: string;
  publishedAt?: string | null;
  status?: string;
}

const BLOCK_TAGS = new Set([
  'p', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote', 'hr', 'br', 'figure', 'figcaption', 'img',
  'a', 'strong', 'b', 'em', 'i', 'u', 's', 'span', 'small', 'mark', 'sup', 'sub', 'code', 'pre',
]);
const SAFE_URL = /^(\/(?!\/)|#|https?:\/\/|mailto:|tel:)/i;

function attr(attrs: string, name: string): string {
  const m = new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(attrs);
  return (m?.[2] ?? m?.[3] ?? '').trim();
}

/** Contenu d'article : structure conservée (titres, listes, citations, images), aucun attribut ni script. */
export function sanitizeArticleHtml(input: string): string {
  const withoutBlocks = input
    .replace(/<(script|style|iframe|object|embed|form|svg|math)[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  return withoutBlocks.replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)([^>]*)>/g, (full, tagRaw: string, attrs: string) => {
    let tag = tagRaw.toLowerCase();
    if (tag === 'h1') tag = 'h2';
    if (!BLOCK_TAGS.has(tag)) return '';
    if (full.startsWith('</')) return ['br', 'hr', 'img'].includes(tag) ? '' : `</${tag}>`;
    if (tag === 'br' || tag === 'hr') return `<${tag}>`;
    if (tag === 'img') {
      const src = attr(attrs, 'src');
      if (!/^https:\/\//i.test(src)) return '';
      const alt = attr(attrs, 'alt').replace(/["<>]/g, '');
      return `<img src="${src.replace(/"/g, '&quot;')}" alt="${alt}" loading="lazy">`;
    }
    if (tag === 'a') {
      const url = attr(attrs, 'href');
      if (!url || !SAFE_URL.test(url)) return '<a>';
      const external = /^https?:\/\//i.test(url);
      return `<a href="${url.replace(/"/g, '&quot;')}"${external ? ' target="_blank" rel="noopener noreferrer"' : ''}>`;
    }
    return `<${tag}>`;
  });
}

/** Texte brut (sans balises) — pour vérifier qu'un contenu n'est pas vide */
const plainText = (html: string) => html.replace(/<(?!img)[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim().replace(/\s+/g, '-').replace(/-+/g, '-')
    .slice(0, 90) || 'communique';
}

function cleanStatus(s: string | undefined): PressStatus | undefined {
  if (s === undefined) return undefined;
  if (s !== 'draft' && s !== 'published') throw new HttpError(400, 'Statut invalide (draft ou published)');
  return s;
}

function parseDate(v: string | null | undefined): Date | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new HttpError(400, 'Date de publication invalide');
  return d;
}

async function uniqueSlug(base: string, excludeId?: string): Promise<string> {
  let slug = base, i = 2;
  // eslint-disable-next-line no-await-in-loop
  while (await prisma.pressArticle.findFirst({ where: { slug, ...(excludeId ? { NOT: { id: excludeId } } : {}) }, select: { id: true } })) {
    slug = `${base}-${i++}`;
  }
  return slug;
}

export const pressService = {
  /** Articles publiés (date de publication passée), du plus récent au plus ancien */
  async listPublished(limit = 20) {
    return prisma.pressArticle.findMany({
      where: { status: 'published', publishedAt: { lte: new Date() } },
      orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
      take: Math.min(Math.max(1, limit), 50),
      select: { id: true, title: true, slug: true, category: true, excerpt: true, contentHtml: true, coverImageUrl: true, publishedAt: true },
    });
  },

  async getPublished(slug: string) {
    const row = await prisma.pressArticle.findFirst({ where: { slug, status: 'published', publishedAt: { lte: new Date() } } });
    if (!row) throw new HttpError(404, 'Communiqué introuvable');
    return row;
  },

  async adminList() {
    return prisma.pressArticle.findMany({ orderBy: [{ publishedAt: { sort: 'desc', nulls: 'first' } }, { createdAt: 'desc' }] });
  },

  async adminGet(id: string) {
    const row = await prisma.pressArticle.findUnique({ where: { id } });
    if (!row) throw new HttpError(404, 'Article introuvable');
    return row;
  },

  async adminCreate(input: PressInput) {
    const title = (input.title ?? '').trim();
    const contentHtml = sanitizeArticleHtml(input.contentHtml ?? '').trim();
    if (!title) throw new HttpError(400, 'Le titre est obligatoire');
    if (!plainText(contentHtml)) throw new HttpError(400, 'Le contenu est obligatoire');
    const status = cleanStatus(input.status) ?? 'draft';
    let publishedAt = parseDate(input.publishedAt) ?? null;
    if (status === 'published' && !publishedAt) publishedAt = new Date();
    return prisma.pressArticle.create({
      data: {
        title, contentHtml, status, publishedAt,
        slug: await uniqueSlug(slugify(input.slug || title)),
        category: input.category?.trim() || null,
        excerpt: input.excerpt?.trim() || null,
      },
    });
  },

  async adminUpdate(id: string, input: PressInput) {
    const row = await pressService.adminGet(id);
    const status = cleanStatus(input.status);
    let publishedAt = parseDate(input.publishedAt);
    // Publication sans date : publiée maintenant
    if ((status ?? row.status) === 'published' && publishedAt === null) publishedAt = new Date();
    if (status === 'published' && publishedAt === undefined && !row.publishedAt) publishedAt = new Date();
    const title = input.title !== undefined ? input.title.trim() : undefined;
    if (title === '') throw new HttpError(400, 'Le titre est obligatoire');
    const contentHtml = input.contentHtml !== undefined ? sanitizeArticleHtml(input.contentHtml).trim() : undefined;
    if (contentHtml !== undefined && !plainText(contentHtml)) throw new HttpError(400, 'Le contenu est obligatoire');
    return prisma.pressArticle.update({
      where: { id },
      data: {
        ...(title !== undefined ? { title } : {}),
        ...(contentHtml !== undefined ? { contentHtml } : {}),
        ...(input.slug ? { slug: await uniqueSlug(slugify(input.slug), id) } : {}),
        ...(input.category !== undefined ? { category: input.category?.trim() || null } : {}),
        ...(input.excerpt !== undefined ? { excerpt: input.excerpt?.trim() || null } : {}),
        ...(status !== undefined ? { status } : {}),
        ...(publishedAt !== undefined ? { publishedAt } : {}),
      },
    });
  },

  /** Bascule publié ↔ brouillon */
  async adminToggle(id: string) {
    const row = await pressService.adminGet(id);
    const next: PressStatus = row.status === 'published' ? 'draft' : 'published';
    return prisma.pressArticle.update({
      where: { id },
      data: { status: next, ...(next === 'published' && !row.publishedAt ? { publishedAt: new Date() } : {}) },
    });
  },

  async adminDelete(id: string) {
    const row = await pressService.adminGet(id);
    if (row.coverPublicId) await deleteFromCloudinary(row.coverPublicId).catch(() => undefined);
    await prisma.pressArticle.delete({ where: { id } });
    return { id };
  },

  async adminUploadCover(id: string, buffer: Buffer, filename: string) {
    const row = await pressService.adminGet(id);
    if (row.coverPublicId) await deleteFromCloudinary(row.coverPublicId).catch(() => undefined);
    const result = await uploadToCloudinary(buffer, cloudinaryPaths.pressCover(id), filename);
    return prisma.pressArticle.update({ where: { id }, data: { coverImageUrl: result.url, coverPublicId: result.publicId } });
  },

  async adminRemoveCover(id: string) {
    const row = await pressService.adminGet(id);
    if (row.coverPublicId) await deleteFromCloudinary(row.coverPublicId).catch(() => undefined);
    return prisma.pressArticle.update({ where: { id }, data: { coverImageUrl: null, coverPublicId: null } });
  },
};
