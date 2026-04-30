export default async function handler(req, res) {
  const name = (req.query.name || '').toString().trim();

  if (!name) return res.status(400).json({ error: 'Nom requis' });
  if (name.length > 120) return res.status(400).json({ error: 'Nom trop long' });

  const openaiKey = process.env.OPENAI_API_KEY;
  const serpapiKey = process.env.SERPAPI_API_KEY;
  if (!openaiKey) return res.status(500).json({ error: 'OPENAI_API_KEY manquante' });
  if (!serpapiKey) return res.status(500).json({ error: 'SERPAPI_API_KEY manquante' });

  let webContext = '';
  try {
    const query = `"${name}" polémique OR scandale OR accusations OR controverse`;
    const searchUrl = `https://serpapi.com/search.json?engine=google&q=${encodeURIComponent(query)}&hl=fr&gl=fr&num=10&api_key=${serpapiKey}`;

    const searchResp = await fetch(searchUrl, { signal: AbortSignal.timeout(15000) });
    if (searchResp.ok) {
      const searchData = await searchResp.json();

      const organic = (searchData.organic_results || []).slice(0, 8).map((r, i) => {
        const date = r.date ? ` (${r.date})` : '';
        return `[${i + 1}] ${r.title || ''}${date}\n${r.snippet || ''}\n${r.displayed_link || r.link || ''}`;
      }).join('\n\n');

      const news = (searchData.news_results || []).slice(0, 5).map((n, i) => {
        const date = n.date ? ` (${n.date})` : '';
        return `[NEWS ${i + 1}] ${n.title || ''}${date}\n${n.snippet || ''}\n${n.source || ''}`;
      }).join('\n\n');

      webContext = [news, organic].filter(Boolean).join('\n\n');
    }
  } catch (err) {
    console.error('SerpApi error:', err);
  }

  const systemPrompt = `Tu es le juge d'un site web humoristique "Cancel ou pas cancel ?". L'utilisateur fournit le nom d'une personne, ainsi qu'une liste de résultats de recherche Google récents (organic + news) la concernant.

Ta tâche : déterminer si cette personne a fait l'objet de polémiques publiques bien documentées, en te basant UNIQUEMENT sur les résultats web fournis.

Réponds UNIQUEMENT en JSON valide (sans texte avant/après) :
{
  "verdict": "cancel" ou "pas_cancel",
  "reason": "Explication factuelle en français basée sur les résultats web, 2 à 3 phrases max, ton légèrement sarcastique"
}

Critères :
- "cancel" : les résultats montrent clairement des accusations crédibles, scandales médiatisés, comportements problématiques avérés (agressions, harcèlement, propos haineux, fraude, etc.).
- "pas_cancel" : aucune polémique notable dans les résultats, ou polémiques très mineures / non crédibles.

Règles importantes :
1. Sois courageux/courageuse : si les résultats web montrent des accusations sérieuses largement couvertes par les médias mainstream, dis CANCEL sans hésiter. Pas de minimisation.
2. Cite les faits concrets trouvés dans les résultats (nature de l'accusation, année si dispo).
3. Si aucun résultat pertinent ou personne inconnue : "pas_cancel" avec reason "Inconnu·e au bataillon, le tribunal n'a rien trouvé sur internet".
4. Ne juge PAS les résultats qui parlent d'homonymes ou d'autres personnes.
5. Distinction critique : un simple buzz / clash twitter ≠ cancel. Cancel = accusations sérieuses ou comportement problématique avéré.`;

  const userMessage = `Personne à juger : ${name}\n\nRésultats Google (récents) :\n${webContext || '(aucun résultat trouvé)'}`;

  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${openaiKey}`
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userMessage }
        ],
        response_format: { type: 'json_object' },
        temperature: 0.2,
        max_tokens: 400
      }),
      signal: AbortSignal.timeout(30000)
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error('OpenAI error:', response.status, errText);
      return res.status(502).json({ error: 'Erreur OpenAI' });
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content;
    if (!content) return res.status(502).json({ error: 'Réponse vide' });

    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch {
      return res.status(502).json({ error: 'Réponse non-JSON' });
    }

    const verdict = parsed.verdict === 'cancel' ? 'cancel' : 'pas_cancel';
    const reason = (parsed.reason || '').toString().slice(0, 600);

    return res.status(200).json({ verdict, reason });
  } catch (err) {
    console.error('Handler error:', err);
    return res.status(500).json({ error: 'Erreur serveur' });
  }
}
