import { createClient } from "@supabase/supabase-js";
import { extractText } from "./extractText.js";

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY;

if (!supabaseUrl || !supabaseSecretKey) {
  throw new Error("Configure SUPABASE_URL e SUPABASE_SECRET_KEY");
}

const supabase = createClient(supabaseUrl, supabaseSecretKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
    detectSessionInUrl: false,
  },
});

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function processNextDocument(): Promise<boolean> {
  const { data: documents, error: claimError } = await supabase.rpc(
    "claim_next_document",
  );

  if (claimError) {
    throw claimError;
  }

  const document = documents?.[0];

  if (!document) {
    return false;
  }

  try {
    const { data: file, error: downloadError } = await supabase.storage
      .from("documents")
      .download(document.storage_path);
    if (downloadError) {
      throw downloadError;
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const text = await extractText(document.original_filename, buffer);
    if (!text.trim()) {
      throw new Error("No text could be extracted from the document");
    }

    console.log(
      `Documento ${document.id}: ${text.length} caracteres extraídos`,
    );
  } catch (error) {
    console.error(`Falha ao processar documento ${document.id}`, error);

    const { error: updateError } = await supabase
      .from("documents")
      .update({ processing_status: "failed" })
      .eq("id", document.id);
    if (updateError) {
      console.error(
        `Falha ao marcar documento ${document.id} como failed`,
        updateError,
      );
    }
  }

  return true;
}

while (true) {
  try {
    const foundDocument = await processNextDocument();

    if (!foundDocument) {
      await delay(5000);
    }
  } catch (error) {
    console.error("Falha no worker", error);
    await delay(5000);
  }
}
