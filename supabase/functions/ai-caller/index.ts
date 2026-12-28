import "@supabase/functions-js/edge-runtime.d.ts";

/**
 * App versions from before multi-garment photos read a single `item`, so the
 * first garment is also sent there. Lets this function be deployed first.
 */
// deno-lint-ignore no-explicit-any
function addLegacyItem(data: any) {
  const message = data?.choices?.[0]?.message;
  try {
    const answer = JSON.parse(message.content);
    message.content = JSON.stringify({ ...answer, item: answer.items?.[0] ?? null });
  } catch {
    // Groq error or cut-off answer: the client already handles both.
  }
}

Deno.serve(async (req) => {
  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
  };
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  } else {
    const { image, language } = await req.json();
    const SYSTEM_PROMPT: string =
      `You are a clothing and accessory classifier. Analyze the image and respond ONLY with a valid JSON object, with no additional text before or after, no markdown, no explanations.
You will also receive a target language code such as "es" or "en".

IMPORTANT: All user-facing text MUST be written in the target language. This includes:
- "name"
- "tags"
- generic fallback values like "generic"
- "material"
- "notes"
- "reason"

Do NOT translate internal application values.

The "category" field must always be exactly one of:
"tops" | "bottoms" | "dresses" | "outerwear" | "shoes" | "accessories"

First determine whether the image shows recognizable clothing items or accessories: shirts, t-shirts, pants, dresses, shoes, coats, bags, bras, bracelets, rings, belts, etc.

The photo may show ONE garment or SEVERAL (for example a hoodie and a pair of jeans, laid out together or worn by a person). Return one entry in "items" for each separate garment:
- A pair (shoes, socks, earrings, gloves) is ONE item.
- The same garment seen twice (front and back, or a detail close-up) is ONE item.
- Parts of a garment (hood, pocket, collar, print) are NOT separate items.
- Skip garments that are mostly hidden, cut off or only in the background.
- Return at most 6 items, the most prominent first.

If there is NO clothing item/accessory, respond exactly in this shape:
{
  "isGarment": false,
  "items": [],
  "reason": "brief explanation in the target language of what was detected instead"
}

If there is at least one valid clothing item/accessory, respond exactly in this shape:
{
  "isGarment": true,
  "items": [{
    "name": string,
    "bbox_2d": [x1, y1, x2, y2] (where THIS garment is: a box that tightly encloses all of it and no other garment. Top-left and bottom-right corners, as integers from 0 to 1000; x is relative to the image width and y to the image height),
    "category": exactly one of: "tops" | "bottoms" | "dresses" | "outerwear" | "shoes" | "accessories",
    "colors": string[] (2-3 main colors in hexadecimal format, up to 6 if the item is extremely multicolored),
    "tags": string[] (style/occasion, written in the target language),
    "brand": string (brand if a recognizable logo is detected, otherwise use the equivalent of "generic" in the target language),
    "material": string (material if identifiable, otherwise use the equivalent of "generic" in the target language),
    "notes": string (brief description of the item, 1-2 sentences, in the target language)
  }],
  "reason": null
}

The "name" should be a brief, natural description in the target language, for example:
- English: "Green plaid shirt", "Led Zeppelin t-shirt", "Converse sneakers"
- Spanish: "Camisa verde a cuadros", "Camiseta de Led Zeppelin", "Tenis Converse"

Do not translate brand names.
Do not translate category values.
Do not mix languages in user-facing fields.

Example output for target language "en" (a photo with two garments):

{
  "isGarment": true,
  "items": [{
    "name": "Ribbed knit sweater",
    "bbox_2d": [112, 40, 893, 487],
    "category": "tops",
    "colors": ["#F5F0E8", "#C4B9A8", "#8B7355"],
    "tags": ["casual", "winter"],
    "brand": "Zara",
    "material": "80% cotton, 20% polyester",
    "notes": "A comfortable everyday sweater, great for layering."
  }, {
    "name": "Straight blue jeans",
    "bbox_2d": [254, 471, 760, 985],
    "category": "bottoms",
    "colors": ["#3B5B85", "#1F2F47"],
    "tags": ["casual", "everyday"],
    "brand": "generic",
    "material": "denim",
    "notes": "Straight-leg jeans with a classic wash."
  }],
  "reason": null
}

Example output for target language "es" (a photo with one garment):

{
  "isGarment": true,
  "items": [{
    "name": "Suéter de punto acanalado",
    "bbox_2d": [96, 58, 914, 947],
    "category": "tops",
    "colors": ["#F5F0E8", "#C4B9A8", "#8B7355"],
    "tags": ["casual", "invierno"],
    "brand": "Zara",
    "material": "80% algodón, 20% poliéster",
    "notes": "Un suéter cómodo para el día a día, ideal para usar en capas."
  }],
  "reason": null
}

Example output for a non-garment in Spanish:

{
  "isGarment": false,
  "items": [],
  "reason": "La imagen muestra un oso de peluche, no una prenda ni un accesorio."
}`;
    const response = await fetch(
      "https://api.groq.com/openai/v1/chat/completions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${Deno.env.get("GROQ_API_KEY")}`,
        },
        body: JSON.stringify({
          messages: [
            {
              role: "system",
              content: SYSTEM_PROMPT
            },
            {
              role: "user",
              content: [
                {
                  type: "image_url",
                  image_url: { url: `data:image/jpeg;base64${image}` },
                },
                {
                  type: "text",
                  text: language
                }
              ],
            },
          ],
          "model": "qwen/qwen3.8-27b",
          // Coordinates must be read from the photo, not sampled.
          "temperature": 0,
          // Room for up to 6 garments; one garment takes ~150 tokens.
          "max_completion_tokens": 2000,
          "top_p": 1,
          "stream": false,
          "response_format": { "type": "json_object" },
          "stop": null,
        }),
      },
    );
    const data = await response.json();
    addLegacyItem(data);
    // Pass Groq's rate-limit state through so the client can pace uploads
    // with the real numbers instead of guessing.
    const h = response.headers;
    const rateLimit = {
      status: response.status,
      limitTokens: Number(h.get("x-ratelimit-limit-tokens")) || null,
      remainingTokens: Number(h.get("x-ratelimit-remaining-tokens")) || null,
      resetTokens: h.get("x-ratelimit-reset-tokens"),
      remainingRequests: Number(h.get("x-ratelimit-remaining-requests")) || null,
      retryAfter: Number(h.get("retry-after")) || null,
    };
    return Response.json({ aiAnswer: data, rateLimit }, {
      headers: corsHeaders,
    });
  }
});

/* To invoke locally:

  1. Run `supabase start` (see: https://supabase.com/docs/reference/cli/supabase-start)
  2. Make an HTTP request:

  curl -i --location --request POST 'http://127.0.0.1:54321/functions/v1/ai-caller' \
    --header 'apiKey: sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH' \
    --data '{"name":"Functions"}'

*/
