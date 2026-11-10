import { container } from "@/infra/container";
import { hasUnpublishedChanges, type LandingPage } from "@/core/landing/landing.entity";

async function userRef(id: string | null) {
  if (!id) return null;
  const user = await container.users.getById(id).catch(() => null);
  return user ? { id: user.id, name: user.name } : null;
}

/** The landing as the editor reads it: draft, published, who and when. */
export async function toLandingDto(page: LandingPage) {
  const [draftUpdatedBy, publishedBy] = await Promise.all([
    userRef(page.draftUpdatedByUserId),
    userRef(page.publishedByUserId),
  ]);
  return {
    draft: page.draftData,
    published: page.publishedData,
    draftUpdatedAt: page.draftUpdatedAt,
    draftUpdatedBy,
    publishedAt: page.publishedAt,
    publishedBy,
    hasUnpublishedChanges: hasUnpublishedChanges(page),
  };
}

export { userRef };
