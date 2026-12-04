import Fastify, { FastifyReply, FastifyRequest } from "fastify";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { extname } from "node:path";
import multipart from "@fastify/multipart";

const supabaseUrl = process.env.SUPABASE_URL;
const supabasePublishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;
const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY;
const adminUserId = process.env.SUPABASE_ADMIN_USER_ID;

if (
  !supabaseSecretKey ||
  !supabaseUrl ||
  !adminUserId ||
  !supabasePublishableKey
) {
  throw new Error(
    "Configure SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY e SUPABASE_ADMIN_USER_ID",
  );
}

const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
    detectSessionInUrl: false,
  },
});

const storageClient = createClient(supabaseUrl, supabaseSecretKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
    detectSessionInUrl: false,
  },
});

const app = Fastify({
  logger: true,
});

await app.register(multipart, {
  throwFileSizeLimit: true,
  limits: {
    fileSize: 6 * 1024 * 1024,
    files: 1,
    fields: 0,
    parts: 1,
  },
});

async function requireAdmin(request: FastifyRequest, reply: FastifyReply) {
  const token = request.headers.authorization?.match(/^Bearer (.+)$/)?.[1];

  if (!token) {
    return reply.code(401).send({ error: "Unauthorized" });
  }

  const { data, error } = await supabase.auth.getUser(token);

  if (error || !data.user) {
    return reply.code(401).send({ error: "Unauthorized" });
  }

  if (data.user.id !== adminUserId) {
    return reply.code(403).send({ error: "Forbidden" });
  }
}

app.get("/health", async () => ({ status: "ok" }));

app.get("/admin", { preHandler: requireAdmin }, async () => ({
  authenticated: true,
}));

app.post("/documents", { preHandler: requireAdmin }, async (request, reply) => {
  const file = await request.file();
  if (!file) {
    return reply.code(400).send({ error: "Send one file in the 'file' field" });
  }

  let buffer: Buffer;

  try {
    buffer = await file.toBuffer();
  } catch (error) {
    if (error instanceof app.multipartErrors.RequestFileTooLargeError) {
      return reply.code(413).send({ error: "File exceeds the 6 MiB limit" });
    }
    throw error;
  }

  const extension = extname(file.filename).toLowerCase();
  const contentTypes: Record<string, string> = {
    ".pdf": "application/pdf",
    ".csv": "text/csv",
    ".xlsx":
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  };

  const contentType = contentTypes[extension];

  if (!contentType) {
    return reply
      .code(415)
      .send({ error: "Only PDF, CSV and XLSX files are accepted" });
  }

  const path = `${randomUUID()}${extension}`;
  const { data, error } = await storageClient.storage
    .from("documents")
    .upload(path, buffer, { contentType, upsert: false });

  if (error) {
    request.log.error({ err: error }, "Supabase Storage upload failed");
    return reply.code(502).send({ error: "Could not storage the file" });
  }

  const { data: document, error: insertError } = await storageClient
    .from("documents")
    .insert({
      original_filename: file.filename,
      storage_path: data.path,
      content_type: contentType,
      file_size_bytes: buffer.length,
    })
    .select("id")
    .single();

  if (insertError) {
    request.log.error(
      { err: insertError },
      "Supabase document metadata insert failed",
    );

    const { error: cleanupError } = await storageClient.storage
      .from("documents")
      .remove([data.path]);

    if (cleanupError) {
      request.log.error(
        { err: cleanupError, path: data.path },
        "Supabase Storage cleanup failed",
      );
    }

    return reply.code(502).send({ error: "Could not save document metadata" });
  }

  return reply
    .code(201)
    .send({ id: document.id, path: data.path, processing_status: "pending" });
});

await app.listen({ port: 4000 });
