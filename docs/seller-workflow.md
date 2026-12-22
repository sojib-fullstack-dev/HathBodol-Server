# Seller workflow API

All seller endpoints are under `/api/v1/sellers` and require the Better Auth
session. Listing, order, sales, and dashboard endpoints require an approved
seller. Seller applications are stored in `sellerApplications`; seller accounts
remain in `users`.

## Seller application

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/application` | Read the signed-in seller's latest application |
| POST | `/application/reapply` | Resubmit a rejected application |
| POST | `/application/document` | Upload a PDF, JPEG, or PNG identity document (maximum 5 MB) |

Identity files are stored privately in the MongoDB GridFS bucket
`sellerApplicationDocuments`. The application stores the file reference and
metadata. They are not sent to ImgBB. Only an administrator can download a
file through `GET /api/v1/admin/seller-applications/:id/document`. An
application cannot be approved until a valid document has been uploaded.

## Listings and seller workspace

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/dashboard` | Real listing and paid-sales summary |
| GET, POST | `/listings` | List or create listings |
| GET, PATCH, DELETE | `/listings/:id` | Read, edit, or delete an owned listing |
| POST | `/listings/images` | Upload a public listing photo |
| GET | `/orders` | Read seller orders |
| PATCH | `/orders/:id/shipped` | Mark a confirmed order as shipped |
| GET | `/sales` | Read paid seller orders |

New and edited listings are sent for review. Public listing photos use ImgBB;
configure `IMGBB_API_KEY` in the server environment. Never use that public image
host for identity documents.
