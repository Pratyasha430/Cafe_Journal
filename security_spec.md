# Security Specification — Cafe Finder Firestore Rules

## 1. Data Invariants
1. **No PII in public cafe records**: `/cafes/{placeId}`, `/cafes/{placeId}/photos/{photoId}`, and `/cafes/{placeId}/menuItems/{itemId}` store only public cafe content and opaque Firebase Auth UIDs (`ownerId`, `uploaderId`). No emails, phone numbers, or user credentials are stored.
2. **Master Gate Ownership**: A `photos/{photoId}` or `menuItems/{itemId}` document can only be created, updated, or deleted if the parent `/cafes/{placeId}` document exists and its `ownerId` strictly equals `request.auth.uid`.
3. **Immutable Ownership & Identifiers**: `placeId`, `ownerId`, `uploaderId`, `photoId`, `itemId`, `storagePath`, `userId`, `date`, and `createdAt` can never change after creation.
4. **Verified Accounts Only for Writes**: Every write requires `request.auth != null && request.auth.token.email_verified == true`.
5. **Public Read for Catalog Content**: Anyone browsing Cafe Finder may view cafe profiles, owner-uploaded photos, and menu items (`get` and `list`), constrained on list queries so documents match their parent `placeId` and valid identifier format.
6. **Strict Private User Favourites Isolation**: `/users/{userId}/favourites/{placeId}` is strictly private to the owning verified user (`request.auth.uid == userId && resource.data.userId == request.auth.uid`). No cross-user reads, writes, or guest writes are permitted.
7. **Google Places Terms Compliance**: User favourites store only `placeId`, `userId`, user `note`, `tags` (personal tags, ambience tags, collections, must-try items, noise, passport visit flags `visited`/`orderedDish`/`cupRating`/`visitDate`, `visitStatus`, `personalRating`, `visitMemory`, `topRank`), `date` (`YYYY-MM-DD`), and server timestamps—never Google Maps place names, addresses, coordinates, ratings, or photos.
8. **Strict Schema & Bounds**: Every create validates required keys (`hasAll`) and allowed keys (`hasOnly`). Every update calls `isValid[Entity](incoming(), ...)` and enforces `affectedKeys().hasOnly(...)` with server timestamp `request.time`.
9. **Storage URL Integrity**: Photo URLs must be empty (`""` where optional) or start with `https://` and stay under 1000 chars. `storagePath` must match the scoped `cafes/{placeId}/...` prefix.
10. **Private User Food Preferences Isolation**: `/users/{userId}` stores only `userId`, `cravings` (max 20 items, <= 50 chars), `dietaryTags` (max 12 items, <= 40 chars), `activeCraving`, and timestamps. `allow list` is explicitly denied; only the verified owner may write or delete their own document.
11. **Community Dish Price Logs**: `/priceLogs/{logId}` stores only `logId`, `placeId`, opaque `userId`, `dishName`, `platform` (`dine_in` | `swiggy` | `zomato`), `priceInr` (`10..50000`), `note`, and timestamps—no PII and no Google Place names/addresses/ratings. Only verified owners of `userId` may create, update, or delete their own price log.
12. **7-Day Menu Cache Isolation**: `/menuCache/{placeId}` stores only `placeId`, `createdByUid`, `updatedByUid`, `found`, `currency`, `summary`, bounded `items`/`sources`/`menuBoardPhotos`/`foodPhotos`, `expiresAtMs`, and server timestamps—no PII and no Google Place data. Collection `list` queries are disabled (`allow list: if false`); single-doc `get` is permitted for valid `placeId`s, and writes require verified users with bounded expiry (`<= 8 days`), immutable `createdByUid`/`createdAt`, and non-expired cache overwrite protection.

## 2. The "Dirty Dozen" Payloads (All MUST return PERMISSION_DENIED)
1. **Identity Spoofing on Cafe Claim**: `POST /cafes/ChIJ123` with `ownerId: "victimUid"` when `auth.uid == "attackerUid"`.
2. **Unverified Email Write**: `POST /cafes/ChIJ123` or `POST /users/u1/favourites/ChIJ123` when `auth.token.email_verified == false`.
3. **Shadow Field Injection**: `POST /cafes/ChIJ123` adding `"isVerified": true` or `POST /users/u1/favourites/ChIJ123` adding `"displayName": "Stolen Google Place Name"`.
4. **Owner Hijack on Update**: `PATCH /cafes/ChIJ123` changing `ownerId` to `"attackerUid"`, or `PATCH /users/u1/favourites/ChIJ123` changing `userId` to `"attackerUid"`.
5. **Timestamp Forgery on Create**: `POST /cafes/ChIJ123` or `POST /users/u1/favourites/ChIJ123` with client-supplied `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
6. **Orphan Photo Write**: `POST /cafes/nonexistentPlace/photos/p1` when `/cafes/nonexistentPlace` does not exist.
7. **Cross-Owner Photo Upload**: `POST /cafes/ChIJ123/photos/p1` by `"otherUser"` when parent cafe `ownerId` is `"cafeOwner"`.
8. **Invalid Category / Oversized Mood Tag**: `POST /cafes/ChIJ123/photos/p1` with `category: "unrelated_banner"`, or `POST /users/u1/favourites/ChIJ123` with `tags: [""]` or a 41+ character tag string.
9. **JavaScript/HTTP URL Injection**: `POST /cafes/ChIJ123/photos/p1` with `url: "javascript:alert(1)"` or `"http://insecure.example/x.jpg"`.
10. **Path Traversal in storagePath**: `POST /cafes/ChIJ123/photos/p1` with `storagePath: "cafes/otherCafe/photos/steal.jpg"`.
11. **Value Poisoning on Update**: `PATCH /cafes/ChIJ123/menuItems/m1` updating `price` to boolean `true`, or `PATCH /users/u1/favourites/ChIJ123` updating `personalRating` to `99`.
12. **ID Poisoning & Cross-User Access**: `POST /cafes/bad$id!` or `GET/POST /users/victimUid/favourites/ChIJ123` authenticated as `attackerUid`.
13. **Menu Cache Tampering & Unbounded Expiry**: `POST /menuCache/ChIJ123` with `createdByUid: "victimUid"`, `expiresAtMs` > 8 days in the future, or non-HTTPS `url` in `sources`/`foodPhotos`, or `PATCH /menuCache/ChIJ123` overwriting a fresh non-expired entry by a different user.
