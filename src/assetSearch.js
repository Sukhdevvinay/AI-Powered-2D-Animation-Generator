// Tokenizes asset metadata and ranks matching entries so the planner can find
// relevant registered templates and imported artwork from a scene description.

// Define a Set of common English filler words ("stop words") to ignore during keyword search.
const STOP_WORDS = new Set([
  // The indefinite article 'a'.
  'a',
  // The indefinite article 'an'.
  'an',
  // The conjunction 'and'.
  'and',
  // The preposition 'at'.
  'at',
  // The preposition 'by'.
  'by',
  // The preposition 'for'.
  'for',
  // The preposition 'from'.
  'from',
  // The preposition 'in'.
  'in',
  // The preposition 'into'.
  'into',
  // The preposition 'near'.
  'near',
  // The preposition 'of'.
  'of',
  // The preposition 'on'.
  'on',
  // The conjunction 'or'.
  'or',
  // The definite article 'the'.
  'the',
  // The preposition 'to'.
  'to',
  // The preposition 'with'.
  'with',
// End of stop words set.
]);

// Helper function to break down a text string into individual lowercase search words (tokens) and simple singular forms.
function searchTokens(value) {
  // Convert text to lowercase and chain cleaning steps.
  return value
    // Turn the entire string into lowercase letters for case-insensitive matching.
    .toLowerCase()
    // Split the text on anything that is not a letter or number (spaces, hyphens, punctuation).
    .split(/[^a-z0-9]+/)
    // Filter out any empty strings resulting from the split.
    .filter(Boolean)
    // Expand words to also include their root singular versions (e.g. "parties" -> "party", "trees" -> "tree").
    .flatMap((token) => {
      // If word is longer than 4 characters and ends with 'ies', add both the word and its singular ending with 'y'.
      if (token.length > 4 && token.endsWith('ies')) {
        // Return array with both forms.
        return [token, `${token.slice(0, -3)}y`];
      // End of 'ies' check.
      }
      // If word is longer than 3 characters and ends with 's', add both the plural and singular form without 's'.
      if (token.length > 3 && token.endsWith('s')) {
        // Return array with both forms.
        return [token, token.slice(0, -1)];
      // End of 's' check.
      }
      // Otherwise, return just the token itself.
      return [token];
    // End of flatMap callback.
    });
// End of searchTokens function.
}

// Main function to score and rank asset metadata entries against a search query string.
export function searchAssetMetadata(query, entries, limit = 8) {
  // If query is not a valid non-empty string, return an empty array of results immediately.
  if (typeof query !== 'string' || !query.trim()) return [];
  // Verify that the entries argument passed in is indeed an array.
  if (!Array.isArray(entries)) {
    // Throw an error if entries is not an array.
    throw new Error('Asset search entries must be an array.');
  // End of array check.
  }
  // Verify that limit is an integer between 1 and 50.
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    // Throw an error if limit is out of acceptable range.
    throw new Error('Asset search limit must be an integer from 1 to 50.');
  // End of limit check.
  }

  // Generate tokens from the user's query and store them in a Set for fast lookup.
  const queryTokens = new Set(searchTokens(query));
  // Remove any stop words (like 'the', 'a', 'in') from the search query tokens.
  for (const word of STOP_WORDS) queryTokens.delete(word);
  // If no meaningful keywords remain after stripping stop words, return no matches.
  if (queryTokens.size === 0) return [];

  // Iterate over each asset entry to score how well it matches the search tokens.
  return entries
    // Map each entry to include a matchScore calculation.
    .map((entry) => {
      // Helper to score how many query tokens match words in a specific text property.
      const scoreField = (value, weight) =>
        // Tokenize the field's text and accumulate weight points for every matching token.
        searchTokens(value ?? '').reduce(
          // If the token exists in the query, add the weight; otherwise add 0.
          (score, token) => score + (queryTokens.has(token) ? weight : 0),
          // Initial score accumulator starts at 0.
          0,
        // End of reduce.
        );
      // Ensure tags is a valid array, defaulting to an empty array if missing.
      const tags = Array.isArray(entry.tags) ? entry.tags : [];
      // Calculate total match score by checking ID (weight 4), label/name (weight 3), category (weight 1), and tags (weight 2).
      const matchScore =
        // Asset ID matches are highest priority (e.g. direct name matches like "tree").
        scoreField(entry.id, 4) +
        // Asset label or display name matches have high priority.
        scoreField(entry.label ?? entry.name, 3) +
        // Asset category matches provide a small boost.
        scoreField(entry.category, 1) +
        // Sum up tag matches across all tags on this asset.
        tags.reduce((total, tag) => total + scoreField(tag, 2), 0);
      // Return a copy of the entry with its calculated matchScore attached.
      return { ...entry, matchScore };
    // End of map.
    })
    // Filter to keep only entries that had at least one matching keyword (score > 0).
    .filter((entry) => entry.matchScore > 0)
    // Sort matching entries descending by score, with alphabetical ID comparison as tiebreaker.
    .sort(
      // Comparison function between two entries.
      (first, second) =>
        // Primary sort: higher matchScore comes first.
        second.matchScore - first.matchScore ||
        // Secondary sort: alphabetical order of ID if scores are tied.
        String(first.id).localeCompare(String(second.id)),
    // End of sort.
    )
    // Cut the array to return only up to the requested maximum number of results.
    .slice(0, limit);
// End of searchAssetMetadata function.
}
