export default async function handler(req, res) {
  const name = (req.query.name || '').toString().trim();

  if (!name) {
    return res.status(400).json({ error: 'Nom requis' });
  }

  if (name.length > 120) {
    return res.status(400).json({ error: 'Nom trop long' });
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'OPENAI_API_KEY manquante' });
  }

  const systemPrompt = `Tu es un assistant pour un site web humoristique "Cancel ou pas cancel ?". L'utilisateur te donne le nom d'une personnalité publique (artiste, politique, sportif, influenceur, etc.).

Ta tâche : déterminer si cette personne a fait l'objet de polémiques publiques majeures bien documentées dans les médias.

Réponds UNIQUEMENT en JSON valide, sans texte avant ou après, avec ce format strict :
{
  "verdict": "cancel" ou "pas_cancel",
  "reason": "Explication factuelle en français, 2 phrases max"
}

Critères :
- "cancel" = polémique publique majeure et bien documentée (scandale médiatisé, accusations sérieuses crédibles, comportement problématique avéré et largement couvert par les médias mainstream).
- "pas_cancel" = pas de polémique notable connue, ou personne pas suffisamment publique pour avoir un dossier.

Si tu ne connais pas la personne : "pas_cancel" avec reason "Inconnu·e au bataillon, on ne peut rien dire".

Reste factuel, ton légèrement sarcastique mais sans jugement moral. Cite des faits publiquement connus, pas de spéculation.`;

  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: name }
        ],
        response_format: { type: 'json_object' },
        temperature: 0.3,
        max_tokens: 300
      })
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error('OpenAI error:', response.status, errText);
      return res.status(502).json({ error: 'Erreur OpenAI' });
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      return res.status(502).json({ error: 'Réponse vide' });
    }

    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch {
      return res.status(502).json({ error: 'Réponse non-JSON' });
    }

    const verdict = parsed.verdict === 'cancel' ? 'cancel' : 'pas_cancel';
    const reason = (parsed.reason || '').toString().slice(0, 500);

    return res.status(200).json({ verdict, reason });
  } catch (err) {
    console.error('Handler error:', err);
    return res.status(500).json({ error: 'Erreur serveur' });
  }
}
