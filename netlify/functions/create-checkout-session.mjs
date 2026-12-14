const PRICE_MAP = {
  // Pacchetti principali ENDOR studio
  audit: "price_1Ul4gYFN9YHbiGPIdGH7hscz",
  base: "price_1Ul4grFN9YHbiGPIlH9TPFHj",
  mid: "price_1Ul4hBFN9YHbiGPIBPKi7zdi",
  full: "price_1Ul4hYFN9YHbiGPIbGHKiVLY",

  // Integrazioni modulari
  logo: "price_1Ul4hvFN9YHbiGPI5QvkLRsc",
  palette: "price_1Ul4iJFN9YHbiGPIg4M8zex9",
  templates: "price_1Ul4iYFN9YHbiGPIhShm1eFk"
};

const ALLOWED_LOCALES = new Set(["it", "en", "de", "fr"]);

export async function handler(event) {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) {
    return {
      statusCode: 500,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        error: "STRIPE_SECRET_KEY non configurata nelle variabili d'ambiente di Netlify."
      })
    };
  }

  // Verifica stato sessione al ritorno dal pagamento (?session_id=...)
  if (event.httpMethod === "GET") {
    const sessionId = event.queryStringParameters?.session_id;
    if (!sessionId || !sessionId.startsWith("cs_")) {
      return {
        statusCode: 400,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ error: "session_id non valido" })
      };
    }

    try {
      const res = await fetch(
        `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
        {
          method: "GET",
          headers: { Authorization: `Bearer ${secretKey}` }
        }
      );
      const session = await res.json();
      if (!res.ok) {
        return {
          statusCode: res.status,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ error: session.error?.message || "Errore recupero sessione" })
        };
      }

      return {
        statusCode: 200,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: session.status,
          payment_status: session.payment_status,
          customer_email: session.customer_details?.email || session.customer_email || null,
          amount_total: session.amount_total,
          currency: session.currency
        })
      };
    } catch (err) {
      return {
        statusCode: 500,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ error: "Errore interno durante la verifica del pagamento" })
      };
    }
  }

  if (event.httpMethod !== "POST") {
    return {
      statusCode: 405,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: "Method Not Allowed" })
    };
  }

  try {
    const { tier, addons = [], email, locale } = JSON.parse(event.body || "{}");

    if (!PRICE_MAP[tier]) {
      return {
        statusCode: 400,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ error: "Pacchetto selezionato non valido" })
      };
    }

    const proto = event.headers["x-forwarded-proto"] || "https";
    const host = event.headers.host;
    const origin = event.headers.origin || `${proto}://${host}`;

    const params = new URLSearchParams();
    params.append("mode", "payment");
    params.append("ui_mode", "embedded");
    params.append("return_url", `${origin}/?session_id={CHECKOUT_SESSION_ID}`);
    params.append("allow_promotion_codes", "true");
    params.append("billing_address_collection", "required");

    if (locale && ALLOWED_LOCALES.has(locale)) {
      params.append("locale", locale);
    }

    if (email && typeof email === "string" && email.includes("@")) {
      params.append("customer_email", email.trim());
    }

    // Riga 0: pacchetto principale
    params.append("line_items[0][price]", PRICE_MAP[tier]);
    params.append("line_items[0][quantity]", "1");

    // Righe successive: add-on (esclusi automaticamente se il pacchetto è Brand & Web Ecosystem)
    let index = 1;
    if (tier !== "full" && Array.isArray(addons)) {
      const uniqueAddons = [...new Set(addons)].filter((id) =>
        ["logo", "palette", "templates"].includes(id)
      );
      for (const addonId of uniqueAddons) {
        params.append(`line_items[${index}][price]`, PRICE_MAP[addonId]);
        params.append(`line_items[${index}][quantity]`, "1");
        index++;
      }
    }

    const stripeRes = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: params.toString()
    });

    const session = await stripeRes.json();

    if (!stripeRes.ok) {
      return {
        statusCode: stripeRes.status,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ error: session.error?.message || "Errore API Stripe" })
      };
    }

    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientSecret: session.client_secret })
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: "Errore interno del server" })
    };
  }
}
