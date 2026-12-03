jest.mock('../../config/env.config', () => ({ env: {}, cloudinaryParsed: { cloudName: 'c', apiKey: 'k', apiSecret: 's' } }));
jest.mock('../../common/utils/logger', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));
jest.mock('../../common/utils/s3-client', () => ({ uploadToCloudinary: jest.fn(async () => ({ url: 'https://res.cloudinary.com/x/cover.jpg', publicId: 'pid' })), deleteFromCloudinary: jest.fn() }));
const mockPrisma: Record<string, any> = {
  pressArticle: {
    findMany: jest.fn(async () => []), findFirst: jest.fn(async () => null), findUnique: jest.fn(),
    create: jest.fn(async (a: any) => ({ id: 'a1', ...a.data })), update: jest.fn(async (a: any) => ({ id: 'a1', ...a.data })), delete: jest.fn(),
  },
};
jest.mock('../../database/prisma.service', () => ({ prisma: mockPrisma }));

import { pressService, slugify, sanitizeArticleHtml } from './press.service';

beforeEach(() => jest.clearAllMocks());

describe('Espace presse — service', () => {
  it('slug sans accents ni ponctuation', () => {
    expect(slugify('Primeo lève 1 M€ : l’hôtellerie ivoirienne !')).toBe('primeo-leve-1-m-lhotellerie-ivoirienne');
  });

  it('HTML d’article : structure gardée, scripts et attributs retirés', () => {
    const out = sanitizeArticleHtml('<h1 class="x">Titre</h1><p style="color:red">A <a href="javascript:alert(1)">x</a> <a href="https://primeo.ci">y</a></p><ul><li>1</li></ul><img src="http://x/a.jpg"><img src="https://res.cloudinary.com/a.jpg" alt="Photo" onerror="x()"><iframe src="x"></iframe>');
    expect(out).toBe('<h2>Titre</h2><p>A <a>x</a> <a href="https://primeo.ci" target="_blank" rel="noopener noreferrer">y</a></p><ul><li>1</li></ul><img src="https://res.cloudinary.com/a.jpg" alt="Photo" loading="lazy">');
  });

  it('liste publique : publiés et datés, du plus récent au plus ancien', async () => {
    await pressService.listPublished();
    const arg = mockPrisma.pressArticle.findMany.mock.calls[0][0];
    expect(arg.where.status).toBe('published');
    expect(arg.where.publishedAt.lte).toBeInstanceOf(Date);
    expect(arg.orderBy[0]).toEqual({ publishedAt: 'desc' });
  });

  it('création : brouillon par défaut, HTML nettoyé', async () => {
    const r = await pressService.adminCreate({ title: 'Lancement', contentHtml: '<p onclick="x()">Texte<script>alert(1)</script></p>' });
    expect(r.status).toBe('draft');
    expect(r.publishedAt).toBeNull();
    expect(r.contentHtml).toBe('<p>Texte</p>');
    expect(r.slug).toBe('lancement');
  });

  it('création publiée sans date → datée maintenant', async () => {
    const r = await pressService.adminCreate({ title: 'Lancement', contentHtml: '<p>x</p>', status: 'published' });
    expect(r.publishedAt).toBeInstanceOf(Date);
  });

  it('titre ou contenu manquant → 400', async () => {
    await expect(pressService.adminCreate({ title: '', contentHtml: '<p>x</p>' })).rejects.toMatchObject({ statusCode: 400 });
    await expect(pressService.adminCreate({ title: 'T', contentHtml: '<script>x</script>' })).rejects.toMatchObject({ statusCode: 400 });
  });

  it('bascule publié ↔ brouillon', async () => {
    mockPrisma.pressArticle.findUnique.mockResolvedValueOnce({ id: 'a1', status: 'draft', publishedAt: null });
    const pub = await pressService.adminToggle('a1');
    expect(pub.status).toBe('published');
    expect(pub.publishedAt).toBeInstanceOf(Date);
    mockPrisma.pressArticle.findUnique.mockResolvedValueOnce({ id: 'a1', status: 'published', publishedAt: new Date() });
    expect((await pressService.adminToggle('a1')).status).toBe('draft');
  });

  it('statut inconnu → 400', async () => {
    mockPrisma.pressArticle.findUnique.mockResolvedValueOnce({ id: 'a1', status: 'draft' });
    await expect(pressService.adminUpdate('a1', { status: 'archive' })).rejects.toMatchObject({ statusCode: 400 });
  });
});
