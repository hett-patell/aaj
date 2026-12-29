# Aaj: judge quickstart

**Het Patel · Team ShardListeners · Open Initiative · Sarvam Year-End Hackathon**

You think in Gujarati, work in English and call home in Hindi. Why should
writing a diary mean translating your day first? Aaj lets you speak it, find
the exact words behind a memory, and read a letter from your week.

## Try a complete story without an account, mic or API credits

On the [landing page](https://arm.kingfisher-typhon.ts.net/landing):

1. Switch the labelled example between Gujarati and Hinglish. Open a topic
   and compare the evidence with the original words. This isn't live capture.
2. Open **Try sample Ask**. Search **Rohan**, open the original entry and
   compare the highlighted words with the dated citation. Try **બા**, too.
3. Choose **Cleopatra**: expect *no matching entry*, not an invented answer.
4. Open **Preview sample letter**. Switch English → ગુજરાતી. The two-entry
   count and dates stay the same; the local template changes language.

The two review shortcuts are `/landing#sample-ask` and
`/landing#sample-letter` on the candidate build. They use only the bundled
examples, not a personal diary or a call to Sarvam. If they aren't visible on
the public site yet, its operator needs to deploy that build.

## See the real product

In a **separate demo-only browser profile**, open the diary. If there are sample
entries, use **Clear sample entries** on Today. Use a synthetic story, not a
personal diary. Record a short code-mixed note with a working host or personal
Sarvam key. Compare the saved original with what you said, then ask about a
person or event that **you just introduced**. Open the cited source. Optional:
translate the entry; the original should still be there.

If transcription or quota is unavailable, **type instead**. A keyword result
isn't semantic AI; a local letter isn't a generated letter. Keep the fallback
label visible. Don't show a key, recovery code or another person's data.

**Why return?** Two synthetic entries in the same diary week can become a
weekly letter. For a takeaway, show the aggregate recap/postcard preview, not
a personal name or quote. Aaj keeps diary text on the host; content used for
live AI is sent to Sarvam. “No account” does not mean “everything stays on
this phone.”

## What the evidence supports

| Show this | What it establishes | What it doesn't establish |
|---|---|---|
| Two isolated sample deep links | Local matching, verbatim source, no-match and a template letter | Live speech, semantic retrieval or generated letter quality |
| Checked-in seed regression | 86/86 fields from 15 synthetic entries and 11 languages are exact substrings (16 people, 40 themes, 15 wins, 15 intentions) | Accuracy on unseen recordings or handwriting |
| API tests and fresh build | Wiring, response validation, errors and fallbacks under controlled conditions | A current working host key, latency, quota or phone audio quality |
| Live capture on the exact release | Genuine voice → transcript → grounded memory for that recording | Quality for every language or model |
| Actual translated entry, semantic query and audible letter | Mayura, embeddings and Bulbul working for the shown session **if observed** | That OCR, dubbing or every listed service was exercised |

**Nine credited integrations:** Saaras, Sarvam 105B, Prism, Mayura, Bulbul,
Dictate, Document AI, Token Factory embeddings and Content Studio Dubbing.
Dubbing is opt-in and needs explicit voice-clone consent. Review handwriting
before saving; accuracy on real handwriting hasn't been measured. Voice
Agents backend groundwork is disabled and not counted. Cowork isn't integrated.

[Two-minute presenter script](../demo/DEMO-SCRIPT.md) ·
[Operator's release, real-phone and rollback gates](RELEASE-CHECKLIST.md)
