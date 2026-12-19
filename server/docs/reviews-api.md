# Private work reviews

Reviews are private to their author. They are stored separately from `library_entries` and `personal_score`; adding a review does not add a work to the library, and removing a library entry does not remove the review. There are no public listing or social endpoints in this phase.

All routes require `Authorization: Bearer <session-token>` and use the exact external identity tuple (provider, content type, external ID). Supported content types are `ANIME` and `MANGA`; provider must be the active catalog provider.

```text
GET    /api/reviews/:provider/:type/:id
PUT    /api/reviews/:provider/:type/:id
DELETE /api/reviews/:provider/:type/:id
```

`GET` responds `200 { "review": null }` when no personal review exists. `PUT` creates or replaces the caller's only review for that work and accepts exactly `{ "body": "...", "containsSpoilers": false }`. The body is trimmed plain text, supports newlines and must contain 1–5000 Unicode code points. `PUT` returns `200 { "review": { "id", "externalId", "body", "containsSpoilers", "createdAt", "updatedAt" } }`. Server timestamps are ISO strings; `createdAt` is stable on edits. `DELETE` returns `204`, or `404 REVIEW_NOT_FOUND` if the caller has no review for the identity. The API never returns the account ID or email.

`PUT` resolves only the exact provider/type/external ID with the existing work identity resolver. It does not query AniList or store titles, images, or other provider metadata. `GET` and `DELETE` do not create identities. A missing/unsupported identity returns a controlled validation or provider error; legacy anime IDs without verified external identity are not guessed.

Migration `012_create_work_reviews.sql` creates the review table additively. User deletion cascades to that user's reviews. Work deletion is restricted while reviews reference it. The FK does not reference `library_entries`, so deleting a library entry preserves the review.

Run unit tests and builds from the respective `server` and `client` directories. MySQL validation is optional and must use only an isolated database; see `docs/database-migrations.md` and `docs/testing.md`. Applying migrations remains an explicit operator action.
