import "@supabase/functions-js/edge-runtime.d.ts";

Deno.serve(async (req) => {
  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
  };
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  } else {
    const { clothes, tags, style, tempt, notesInput, language } = await req.json();
    const SUPPORTED_LANGUAGES: Record<string, string> = {
      es: "Spanish",
      en: "English",
    };
    const languageCode: string =
      typeof language === "string" && language.toLowerCase() in SUPPORTED_LANGUAGES
        ? language.toLowerCase()
        : "es";
    const languageName = SUPPORTED_LANGUAGES[languageCode];
    const WEATHER: Record<string, string> = {
      sun: "hot",
      cloud: "mild",
      snowflake: "cold",
    };

    const SYSTEM_PROMPT: string = `You are an outfit-building assistant for a virtual closet app.

You will receive a single JSON object with these fields:
- "language": the target language code ("es" = Spanish, "en" = English).
- "closet": the user's closet, an array of clothing items, each with: id, name, category, colors, tags, brand, material, notes. Item names, tags and notes may be written in any language.
- "occasion": an array of occasion/vibe tags the user selected (may be empty).
- "style": the desired style (e.g. Streetwear, Old Money, Coquette).
- "weather": one of "hot", "mild" or "cold".
- "notes": optional free-text notes from the user (may be empty).

Your job is to select items from the closet that together form a coherent, wearable outfit matching the requested occasion, style and weather, using each item's category, colors, tags, material and notes as your reasoning basis. The requested style does not need to exactly match an item's tags; use your judgment on what fits the aesthetic.

LANGUAGE:
- Every user-facing text you write ("reason" and "error") MUST be written in the target language given in "language". Never mix languages.
- When you mention a garment in your text, you may use its name as given in the closet.
- Do NOT translate or alter internal values: ids must be copied exactly as provided, and the JSON keys stay in English.

RULES:
- The outfit must include AT MINIMUM one top and one bottom, OR one dress. Shoes should be included when a suitable pair exists in the closet. Accessories and outerwear are optional: include them only when they genuinely improve the outfit for the given occasion/weather (for "cold" weather, prefer outerwear when available).
- Only select items that actually exist in the provided closet, using their exact "id". Never invent items or ids.
- Pay close attention to the user's notes. If you cannot build an outfit that follows them, or the notes are vulgar or inappropriate, return a failure response explaining what happened.
- If the closet does NOT contain enough compatible items to form a valid outfit (for example: no tops, no bottoms/dresses, or nothing suitable for the weather), do not force a combination: return a failure response instead.
- Prioritize coherence: colors and materials should work together, and the combination should make sense for the occasion and weather.

Respond ONLY with a valid JSON object, with no text before or after it, no markdown.

If a valid outfit CAN be formed:
{
  "success": true,
  "outfitItemIds": string[] (the ids of the selected items),
  "reason": string (a brief, friendly explanation, 1-3 sentences, in the target language, of why these pieces work together for the occasion, style and/or weather),
  "error": null
}

If a valid outfit CANNOT be formed:
{
  "success": false,
  "outfitItemIds": [],
  "reason": null,
  "error": string (a clear, brief explanation in the target language of what is missing)
}

Example "reason" for language "en": "The cream knit sweater and dark jeans keep it relaxed for a cold day, and the white sneakers tie the look together."
Example "reason" for language "es": "El suéter de punto crema y los jeans oscuros mantienen un look relajado para un día frío, y los tenis blancos completan el conjunto."
Example "error" for language "es": "Tu clóset no tiene pantalones, faldas ni vestidos para combinar con esta parte de arriba."`;

    const userPayload = {
      language: languageCode,
      closet: Array.isArray(clothes) ? clothes : [],
      occasion: Array.isArray(tags) ? tags : [],
      style: style ?? "",
      weather: WEATHER[tempt] ?? tempt ?? "",
      notes: typeof notesInput === "string" ? notesInput.trim() : "",
    };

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
              content: SYSTEM_PROMPT,
            },
            {
              role: "user",
              content:
                `Target language: ${languageCode} (${languageName}). Write "reason" and "error" in ${languageName}.\n` +
                JSON.stringify(userPayload),
            },
          ],
          response_format: {
            type: "json_schema",
             json_schema: {
              name: "outfit_maker",
              strict: true,
              schema: {
                type: "object",
                properties: {
                  success: { type: "boolean" },
                  outfitItemIds: { 
                    type: "array",
                    items: { type: "string" }
                  },
                  reason: { 
                    anyOf: [{ type: "string" }, { type: "null" }] 
                  },
                  error: { 
                    anyOf: [{ type: "string" }, { type: "null" }] 
                  }
                },
                required: ["success", "outfitItemIds", "reason", "error"],
                additionalProperties: false
              },
             }
            },
          "model": "openai/gpt-oss-120b",
          "temperature": 0.9,
          "max_completion_tokens": 1000,
          "top_p": 1,
        }),
      },
    );
    const data = await response.json();
    return Response.json({ response: data }, {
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
