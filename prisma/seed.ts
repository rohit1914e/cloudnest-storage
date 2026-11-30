/**
 * Demo data: a fictional photographer's drive ("Nisha Rao") with folders, images, a PDF, text and CSV
 * files, a second version, a shared folder, a public link and a file in the trash, plus a second
 * account to share with. Everything is invented. Files are uploaded through the real services
 * (reserve quota, PUT to object storage, confirm), so the S3-compatible server must be running:
 *   npm run s3:dev   (in another terminal)   then   npm run db:seed
 */
import "dotenv/config";
import { deflateSync } from "node:zlib";
import bcrypt from "bcryptjs";
import { db } from "../src/lib/db";
import { appUrl } from "../src/lib/config";
import { ensureBucket } from "../src/lib/storage";
import { createFolder } from "../src/lib/drive/folders";
import { initiateUpload, completeUpload } from "../src/lib/drive/uploads";
import { shareItem } from "../src/lib/drive/shares";
import { createLink } from "../src/lib/drive/links";
import { trashItem } from "../src/lib/drive/files";

const PASSWORD = process.env.DEMO_PASSWORD ?? "cloudnest-demo-2026";
const OWNER = "demo@cloudnest.dev";
const FRIEND = "ravi@cloudnest.dev";

// Deterministic noise so the demo looks the same every run.
let seed = 77;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);

function crc32(buf: Buffer): number {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
/** A real PNG: a two-colour gradient with grain, so it previews as an image and has a believable size. */
function png(w: number, h: number, a: [number, number, number], b: [number, number, number], grain: number): Buffer {
  const rows: Buffer[] = [];
  for (let y = 0; y < h; y++) {
    const row = Buffer.alloc(1 + w * 3);
    for (let x = 0; x < w; x++) {
      const t = (x / w + y / h) / 2;
      for (let c = 0; c < 3; c++) row[1 + x * 3 + c] = Math.max(0, Math.min(255, a[c] + (b[c] - a[c]) * t + (rand() - 0.5) * grain));
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
}
function pdf(title: string, lines: string[]): Buffer {
  const text = [`BT /F1 20 Tf 60 740 Td (${title}) Tj ET`, ...lines.map((l, i) => `BT /F1 12 Tf 60 ${700 - i * 20} Td (${l}) Tj ET`)].join("\n");
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

async function put(ownerId: string, folderId: string | null, name: string, type: string, data: Buffer, fileId: string | null = null) {
  const ticket = await initiateUpload(ownerId, { folderId, fileId, name, size: data.length, type });
  if (ticket.method !== "single") throw new Error("seed files are small; expected a single upload");
  const res = await fetch(ticket.url, { method: "PUT", headers: ticket.headers, body: new Uint8Array(data) });
  if (!res.ok) throw new Error(`storage refused ${name}: ${res.status}`);
  return completeUpload(ownerId, ticket.uploadId);
}

async function main() {
  await ensureBucket([appUrl()]);
  await db.user.deleteMany({ where: { email: { in: [OWNER, FRIEND] } } });
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  const quotaBytes = 5n * 1024n ** 3n;
  const owner = await db.user.create({ data: { email: OWNER, name: "Nisha Rao", passwordHash, quotaBytes } });
  const friend = await db.user.create({ data: { email: FRIEND, name: "Ravi Menon", passwordHash, quotaBytes } });

  const photos = await createFolder(owner.id, { parentId: null, name: "Photos" });
  const coorg = await createFolder(owner.id, { parentId: photos.id, name: "Coorg trip" });
  const docs = await createFolder(owner.id, { parentId: null, name: "Documents" });
  const invoices = await createFolder(owner.id, { parentId: docs.id, name: "Invoices" });
  const projects = await createFolder(owner.id, { parentId: null, name: "Client projects" });

  const shots: [string, [number, number, number], [number, number, number], number][] = [
    ["misty-estate.png", [40, 70, 60], [200, 190, 150], 70],
    ["coffee-flowers.png", [90, 50, 40], [230, 210, 200], 60],
    ["waterfall.png", [30, 60, 90], [170, 200, 220], 90],
    ["market-morning.png", [120, 80, 30], [240, 200, 120], 50],
  ];
  for (const [name, a, b, g] of shots) await put(owner.id, coorg.id, name, "image/png", png(900, 600, a, b, g));
  await put(owner.id, photos.id, "portrait-sketch.png", "image/png", png(640, 640, [60, 40, 70], [220, 170, 190], 40));

  await put(owner.id, invoices.id, "invoice-INV-2026-014.pdf", "application/pdf", pdf("Invoice INV-2026-014", ["Studio Kesar", "Brand shoot, 2 days", "Total: 48,000 INR", "Due: 30 days"]));
  await put(owner.id, invoices.id, "invoice-INV-2026-015.pdf", "application/pdf", pdf("Invoice INV-2026-015", ["Adyar Cafe", "Menu photography", "Total: 22,500 INR"]));
  const budget = await put(owner.id, docs.id, "budget-2026.csv", "text/csv", Buffer.from("month,income,expenses\nJan,82000,41000\nFeb,76000,39000\nMar,91000,45000\n"));
  await put(owner.id, docs.id, "budget-2026.csv", "text/csv", Buffer.from("month,income,expenses\nJan,82000,41000\nFeb,76000,39000\nMar,91000,45000\nApr,88000,47000\nMay,95000,52000\n"), budget.id);
  await put(owner.id, docs.id, "shot-list.txt", "text/plain", Buffer.from("Shot list: estate at dawn\n- wide of the mist over the rows\n- close-up of pickers' hands\n- drying yard at noon\n"));
  await put(owner.id, projects.id, "brief-adyar-cafe.txt", "text/plain", Buffer.from("Adyar Cafe menu shoot. 14 dishes, natural light, warm tones. Deliver 40 edited images by Friday.\n"));
  await put(owner.id, projects.id, "delivery-checklist.json", "application/json", Buffer.from(JSON.stringify({ client: "Adyar Cafe", items: ["edit", "export", "upload", "send link"], done: ["edit"] }, null, 2)));
  const old = await put(owner.id, docs.id, "old-contract-draft.txt", "text/plain", Buffer.from("Superseded draft. Replaced by the signed version.\n"));

  // Sharing, a public link and a trashed file.
  await shareItem(owner.id, { targetType: "folder", targetId: projects.id, email: FRIEND, role: "EDITOR" });
  await shareItem(owner.id, { targetType: "file", targetId: budget.id, email: FRIEND, role: "VIEWER" });
  const portfolio = await db.file.findFirstOrThrow({ where: { ownerId: owner.id, name: "waterfall.png" } });
  const { token } = await createLink(owner.id, { fileId: portfolio.id, expiresInDays: 30, password: null, maxDownloads: 0 });
  await trashItem(owner.id, { type: "file", id: old.id });
  await put(friend.id, null, "ravi-notes.txt", "text/plain", Buffer.from("Notes from Ravi. Shared drafts live in Client projects.\n"));

  // Spread upload times over the last month so the storage chart has a shape. (Demo data only.)
  await db.$executeRaw`UPDATE "FileVersion" SET "createdAt" = now() - (random() * interval '28 days') WHERE "ownerId" = ${owner.id}`;
  await db.$executeRaw`UPDATE "File" f SET "createdAt" = v."createdAt", "updatedAt" = v."createdAt" FROM "FileVersion" v WHERE v.id = f."currentVersionId" AND f."ownerId" = ${owner.id}`;

  console.log(`Seeded Nisha Rao's drive. Sign in as ${OWNER} or ${FRIEND} with password ${PASSWORD}`);
  console.log(`Public link to waterfall.png: ${appUrl()}/s/${token}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
