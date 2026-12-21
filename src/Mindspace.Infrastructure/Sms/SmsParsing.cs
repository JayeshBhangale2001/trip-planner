using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Mindspace.Infrastructure.Sms;

/// <summary>One currency mention in an SMS body, with its grounding verdict.</summary>
public sealed record SmsAmountMention(long MinorUnits, string Currency, int Start, int Length, bool Grounded);

public sealed record SmsDateMention(DateTimeOffset Value, string Precision);

public sealed record SmsParseResult(
    string Status,
    string? Kind,
    long? AmountMinor,
    string Currency,
    string? Merchant,
    string? AccountKey,
    string? Reference,
    string? TransactionDate,
    string DatePrecision,
    string Fingerprint,
    string? TemplateId,
    IReadOnlyList<string> Reasons);

/// <summary>A compiled learned template: escaped literals plus bounded field slots. Never executable code.</summary>
public sealed record LearnedTemplateSpec(string Id, string SenderPattern, string SpecJson, bool Enabled);

/// <summary>Granular, independently testable SMS parsing units. Deterministic rules first,
/// learned templates next, and a broad capture gate that never guesses an amount.</summary>
public static class SmsAmountFinder
{
    private static readonly Regex Pattern = new(
        @"(?<cur>₹|Rs\.?|INR)\s*(?<value>[0-9][0-9,]*(?:\.[0-9]{1,2})?)",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly string[] BalanceWords = ["balance", "bal", "limit", "available credit", "credit limit", "outstanding"];

    public static IReadOnlyList<SmsAmountMention> Find(string body)
    {
        var results = new List<SmsAmountMention>();
        foreach (Match match in Pattern.Matches(body))
        {
            if (!TryParseMinor(match.Groups["value"].Value, out var minor)) continue;
            var context = ContextAround(body, match.Index, match.Length).ToLowerInvariant();
            var grounded = !BalanceWords.Any(word => context.Contains(word));
            results.Add(new SmsAmountMention(minor, "INR", match.Index, match.Length, grounded));
        }
        return results;
    }

    public static bool TryParseMinor(string value, out long minor)
    {
        minor = 0;
        var cleaned = value.Replace(",", "", StringComparison.Ordinal).Trim();
        if (!decimal.TryParse(cleaned, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var amount)) return false;
        if (amount <= 0 || amount > 100_000_000m) return false;
        minor = (long)Math.Round(amount * 100m, MidpointRounding.AwayFromZero);
        return minor > 0;
    }

    private static string ContextAround(string body, int start, int length)
    {
        var from = Math.Max(0, start - 48);
        var to = Math.Min(body.Length, start + length + 32);
        return body[from..to];
    }
}

public static class SmsDateFinder
{
    private static readonly string[] SecondFormats =
    [
        "yyyy-MM-dd:HH:mm:ss", "yyyy-MM-dd HH:mm:ss", "yyyy/MM/dd HH:mm:ss",
        "dd/MM/yyyy HH:mm:ss", "dd-MM-yyyy HH:mm:ss", "dd/MM/yyyy hh:mm:ss tt", "dd-MM-yyyy hh:mm:ss tt",
    ];
    private static readonly string[] MinuteFormats =
    [
        "dd/MM/yyyy HH:mm", "dd-MM-yyyy HH:mm", "dd/MM/yyyy hh:mm tt", "dd-MM-yyyy hh:mm tt",
        "d MMM yyyy HH:mm", "dd MMM yyyy HH:mm", "d MMMM yyyy HH:mm", "dd MMMM yyyy HH:mm",
        "d MMM yyyy h:mm tt", "dd MMM yyyy h:mm tt", "d MMMM yyyy h:mm tt", "dd MMMM yyyy h:mm tt",
        "MMM d, yyyy HH:mm", "MMMM d, yyyy HH:mm",
    ];
    private static readonly string[] DateFormats =
    [
        "dd/MM/yyyy", "dd-MM-yyyy", "d MMM yyyy", "dd MMM yyyy", "d MMMM yyyy", "dd MMMM yyyy",
        "MMM d, yyyy", "MMMM d, yyyy", "yyyy-MM-dd",
    ];

    private static readonly Regex SearchPattern = new(
        @"(?<second>\d{4}-\d{2}-\d{2}[: ]\d{2}:\d{2}:\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{4}[: ]\d{1,2}:\d{2}:\d{2}(?:\s*[AP]M)?)"
        + @"|(?<minute>\d{1,2}[/-]\d{1,2}[/-]\d{4}(?:\s+at)?\s+\d{1,2}:\d{2}(?:\s*[AP]M)?|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4}(?:\s+at)?\s+\d{1,2}:\d{2}(?:\s*[AP]M)?)"
        + @"|(?<date>\d{1,2}[/-]\d{1,2}[/-]\d{4}|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4})",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    public static SmsDateMention? Find(string body, DateTimeOffset receivedAt)
    {
        var match = SearchPattern.Match(body);
        if (!match.Success) return null;
        var text = Regex.Replace(match.Value, @"\s+at\s+", " ", RegexOptions.IgnoreCase).Trim();
        var offset = receivedAt.Offset;
        if (match.Groups["second"].Success && TryExact(text, SecondFormats, offset, out var second))
            return new SmsDateMention(second, "second");
        if (match.Groups["minute"].Success && TryExact(text, MinuteFormats, offset, out var minute))
            return new SmsDateMention(minute, "minute");
        if (TryExact(text, DateFormats, offset, out var date))
            return new SmsDateMention(date, "date");
        // A written date we cannot parse exactly is still a date signal for fingerprinting stability.
        return null;
    }

    private static bool TryExact(string text, string[] formats, TimeSpan offset, out DateTimeOffset value)
    {
        if (DateTime.TryParseExact(text, formats, CultureInfo.InvariantCulture,
                DateTimeStyles.AllowWhiteSpaces | DateTimeStyles.AssumeLocal, out var parsed))
        {
            value = new DateTimeOffset(DateTime.SpecifyKind(parsed, DateTimeKind.Unspecified), offset);
            return true;
        }
        value = default;
        return false;
    }
}

public static class SmsAccountKeyFinder
{
    private static readonly Regex CardPattern = new(
        @"(?i)(?:card\s+(?:ending|no\.?)?\s*|ending\s*)(?<mask>[xX\*]{0,4}\s*)(?<last>\d{2,4})\b");
    private static readonly Regex AccountPattern = new(
        @"(?i)(?:a/?c\.?\s*(?:no\.?\s*)?|account\s*(?:no\.?\s*)?[xX\*]*|ac\s+)[\*\s]*(?<last>\d{2,4})\b");
    private static readonly Regex StarPattern = new(@"(?i)(?:[xX\*]{2,}\s*)(?<last>\d{4})\b");

    public static string? Find(string sender, string body)
    {
        var bank = BankFromSender(sender);
        var match = CardPattern.Match(body);
        if (match.Success) return $"{bank}:CARD:{match.Groups["last"].Value}";
        match = AccountPattern.Match(body);
        if (match.Success) return $"{bank}:ACCOUNT:{match.Groups["last"].Value}";
        match = StarPattern.Match(body);
        if (match.Success) return $"{bank}:ACCOUNT:{match.Groups["last"].Value}";
        return null;
    }

    public static string BankFromSender(string sender)
    {
        var letters = new string(sender.Where(char.IsLetter).ToArray()).ToUpperInvariant();
        foreach (var known in new[] { "IDFC", "HDFC", "ICICI", "AXIS", "KOTAK", "SBI", "PNB", "BOI", "CANARA" })
            if (letters.Contains(known, StringComparison.Ordinal)) return known;
        return letters.Length == 0 ? "UNKNOWN" : letters[..Math.Min(6, letters.Length)];
    }
}

public static class SmsReferenceFinder
{
    private static readonly Regex Pattern = new(
        @"(?i)\bref(?:erence)?(?:\s*no\.?|number)?\s*[:#]?\s*(?<ref>[A-Za-z0-9][A-Za-z0-9\-]{2,31})");
    public static string? Find(string body) => Pattern.Match(body) is { Success: true } m ? m.Groups["ref"].Value : null;
}

public static class SmsKindClassifier
{
    public static string Classify(string body, string? templateKind = null)
    {
        if (!string.IsNullOrWhiteSpace(templateKind)) return templateKind;
        var lower = body.ToLowerInvariant();
        if (lower.Contains("towards") && lower.Contains("credit card") && (lower.Contains("thank you for payment") || lower.Contains("payment received") || lower.Contains("bill payment")))
            return "repayment";
        if (lower.Contains("credited") || lower.Contains("received") && lower.Contains("rs"))
        {
            if (lower.Contains("from your") || lower.Contains("transfer")) return "transfer";
            return "income";
        }
        if (lower.Contains("transferred") || lower.Contains("funds transferred")) return "transfer";
        if (new[] { "spent", "debited", "sent", "paid", "withdrawn", "charged", "purchase", "autopay", "mandate" }
            .Any(lower.Contains)) return "expense";
        if (lower.Contains("refunded") || lower.Contains("refund")) return "income";
        return "unknown";
    }
}

/// <summary>On-device/server exclusion gate: OTPs, declines, reminders, statements and
/// balance/limit-only alerts must never become transactions.</summary>
public static class SmsPreFilter
{
    private static readonly string[] TransactionWords =
        ["spent", "debited", "credited", "sent", "paid", "withdrawn", "purchase", "charged", "refunded", "autopay", "mandate", "received"];

    public static string? DropReason(string body)
    {
        var lower = body.ToLowerInvariant();
        if (lower.Contains("otp") || lower.Contains("one-time") || lower.Contains("one time password")
            || lower.Contains("verification code") || lower.Contains("security code"))
            return "otp";
        if (lower.Contains("declined") || lower.Contains("unsuccessful") || lower.Contains("transaction failed"))
            return "declined";
        var hasTransactionWord = TransactionWords.Any(lower.Contains);
        if (Regex.IsMatch(lower, @"used\s+[\d.]+%\s+of\s+(the\s+)?(credit\s+)?limit")
            && !new[] { "spent", "debited", "credited", "sent", "withdrawn" }.Any(lower.Contains))
            return "limit_alert";
        if (!hasTransactionWord && (lower.Contains("balance") || lower.Contains("avail bal") || lower.Contains("available balance")))
            return "balance_only";
        if (!hasTransactionWord && new[] { "reminder", "payment due", "amount due", "minimum amount due", "statement" }.Any(lower.Contains))
            return "reminder_or_statement";
        return null;
    }

    public static bool IsCapturable(string body, IReadOnlyList<SmsAmountMention> mentions)
    {
        if (mentions.Count > 0) return true;
        var lower = body.ToLowerInvariant();
        return TransactionWords.Any(word => lower.Contains(word))
            && Regex.IsMatch(body, @"\d");
    }
}

public static class SmsFingerprint
{
    public static string For(string sender, string body, string? kind, long? amountMinor, string? accountKey, string? reference, string datePrecision, DateTimeOffset receivedAt)
    {
        var senderKey = SmsAccountKeyFinder.BankFromSender(sender);
        string material;
        if (!string.IsNullOrWhiteSpace(reference))
        {
            material = string.Join("|", senderKey, accountKey ?? "", reference, kind ?? "", amountMinor?.ToString(CultureInfo.InvariantCulture) ?? "");
        }
        else
        {
            var normalized = Regex.Replace(body.Trim().ToLowerInvariant(), @"\s+", " ");
            var receipt = string.Equals(datePrecision, "none", StringComparison.OrdinalIgnoreCase)
                ? receivedAt.ToString("yyyy-MM-ddTHH:mm", CultureInfo.InvariantCulture)
                : "";
            material = string.Join("|", senderKey, accountKey ?? "", normalized, kind ?? "", amountMinor?.ToString(CultureInfo.InvariantCulture) ?? "", receipt);
        }
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(material))).ToLowerInvariant();
    }
}

/// <summary>
/// Compiles a learned template from uniquely-located, reviewed field values in one example SMS.
/// Refuses ambiguity (a value occurring more than once, overlapping fields, no amount) instead of
/// guessing. Matching builds a bounded regex of escaped literals and fixed field slots; the
/// resulting regex is data, never model-supplied code executed anywhere.
/// </summary>
public static class LearnedTemplateCompiler
{
    private static readonly Dictionary<string, string> FieldPatterns = new(StringComparer.OrdinalIgnoreCase)
    {
        ["amount"] = @"(?:₹|Rs\.?|INR)\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?",
        ["date"] = @"[0-9]{1,4}[-/: ][0-9A-Za-z: ,/-]{2,24}",
        ["reference"] = @"[A-Za-z0-9][A-Za-z0-9\-]{2,31}",
        ["account"] = @"[xX\*]{0,4}\d{2,4}",
        ["merchant"] = @".+?",
        ["kind"] = @"(?:spent|debited|credited|sent|paid|withdrawn|received|refunded)",
    };

    public sealed record Segment(string? Literal, string? Field);

    public static string Compile(IReadOnlyDictionary<string, string> fields, string exampleBody)
    {
        if (!fields.ContainsKey("amount")) throw new InvalidOperationException("A learned template needs an amount field.");
        var located = new List<(string Field, int Start, int Length)>();
        foreach (var (field, value) in fields)
        {
            if (string.IsNullOrWhiteSpace(value)) continue;
            var first = exampleBody.IndexOf(value, StringComparison.OrdinalIgnoreCase);
            if (first < 0) throw new InvalidOperationException($"Field '{field}' was not found in the example.");
            var second = exampleBody.IndexOf(value, first + 1, StringComparison.OrdinalIgnoreCase);
            if (second >= 0) throw new InvalidOperationException($"Field '{field}' appears more than once; refusing to learn an ambiguous template.");
            located.Add((field, first, value.Length));
        }
        located.Sort((a, b) => a.Start.CompareTo(b.Start));
        for (var i = 1; i < located.Count; i++)
            if (located[i].Start < located[i - 1].Start + located[i - 1].Length)
                throw new InvalidOperationException("Learned fields overlap; refusing to learn an ambiguous template.");
        var segments = new List<Segment>();
        var cursor = 0;
        foreach (var item in located)
        {
            if (item.Start > cursor) segments.Add(new Segment(exampleBody[cursor..item.Start], null));
            segments.Add(new Segment(null, item.Field));
            cursor = item.Start + item.Length;
        }
        if (cursor < exampleBody.Length) segments.Add(new Segment(exampleBody[cursor..], null));
        if (!segments.Any(s => !string.IsNullOrWhiteSpace(s.Literal))) throw new InvalidOperationException("A learned template needs some fixed text around its fields.");
        var segmentNodes = segments.Select(s => s.Literal is not null
            ? new JsonObject { ["literal"] = s.Literal }
            : new JsonObject { ["field"] = s.Field!.ToLowerInvariant() }).ToArray();
        var spec = new JsonObject { ["v"] = 1, ["segments"] = new JsonArray(segmentNodes) };
        return spec.ToJsonString();
    }

    public static bool TryMatch(string specJson, string body, out Dictionary<string, string> fields)
    {
        fields = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        try
        {
            using var doc = JsonDocument.Parse(specJson);
            var pattern = new StringBuilder("^");
            var names = new List<string>();
            foreach (var segment in doc.RootElement.GetProperty("segments").EnumerateArray())
            {
                if (segment.TryGetProperty("literal", out var literal)) pattern.Append(Regex.Escape(literal.GetString() ?? ""));
                else if (segment.TryGetProperty("field", out var field))
                {
                    var name = field.GetString() ?? "";
                    if (!FieldPatterns.TryGetValue(name, out var slot)) return false;
                    pattern.Append($"(?<{name}>{slot})");
                    names.Add(name);
                }
            }
            var match = Regex.Match(body, pattern.ToString(), RegexOptions.IgnoreCase);
            if (!match.Success) return false;
            foreach (var name in names) fields[name] = match.Groups[name].Value.Trim();
            return fields.ContainsKey("amount");
        }
        catch (JsonException) { return false; }
    }
}

/// <summary>Orchestrates the granular units: pre-filter, learned templates, deterministic bank
/// rules, then a grounded-amount fallback. Unknown financial SMS are captured without an
/// invented amount.</summary>
public sealed class SmsParser
{
    private sealed record Rule(string Id, Regex Pattern, string Kind);

    private static readonly Rule[] Rules =
    [
        new("idfc-card-spent", new Regex(@"(?is)INR\s*(?<amt>[0-9][0-9,]*(?:\.[0-9]{1,2})?)\s+spent\s+on\s+(?<merch>.+?)\s+Card\s+ending\s+(?<acct>[xX\*]*\s*\d{2,4})\b.*?on\s+(?<date>\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})\s+at\s+(?<time>\d{1,2}:\d{2}\s*[AP]M)", RegexOptions.Compiled), "expense"),
        new("hdfc-spent-card", new Regex(@"(?is)Spent\s+Rs\.?\s*(?<amt>[0-9][0-9,]*(?:\.[0-9]{1,2})?)\s+On\s+(?<merch>.+?)\s+Card\s+[xX\*]*(?<acct>\d{2,4})\b.*?At\s+(?<at>.+?)\s+On\s+(?<date>\d{4}-\d{2}-\d{2}:\d{2}:\d{2})", RegexOptions.Compiled), "expense"),
        new("hdfc-sent-upi", new Regex(@"(?is)Sent\s+Rs\.?\s*(?<amt>[0-9][0-9,]*(?:\.[0-9]{1,2})?)\s+From\s+(?<from>.+?)\s+A/C\s*\*?\s*(?<acct>\d{2,4})\b\s+To\s+(?<merch>.+?)\s+On\s+(?<date>[^\n]*?)(?:\s+Ref\.?\s*(?<ref>[A-Za-z0-9]+))?\s*(?:\n|$)", RegexOptions.Compiled), "expense"),
        new("hdfc-debit-card", new Regex(@"(?is)(?:Spent|Withdrawn)\s+Rs\.?\s*(?<amt>[0-9][0-9,]*(?:\.[0-9]{1,2})?)\s+From\s+.*?\s+Card\s+[xX\*]*(?<acct>\d{2,4})\b(?:\s+At\s+(?<merch>.+?))?(?:\s+On\s|[\n.]|$)", RegexOptions.Compiled), "expense"),
        new("idfc-repayment", new Regex(@"(?is)Thank you for payment.*?Rs\.?\s*(?<amt>[0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*towards\s+(?<merch>.+?)(?:\s+Credit Card|\s+on\s+|$)", RegexOptions.Compiled), "repayment"),
        new("hdfc-credit-alert", new Regex(@"(?is)(?:Credit Alert!?.*?credited|credited)(?:\s+to\s+your\s+account)?\s*(?:with\s+)?(?:Rs\.?\s*)?(?<amt>[0-9][0-9,]*(?:\.[0-9]{1,2})?)(?:\s+from\s+(?:VPA\s+)?(?<merch>[A-Za-z0-9@._\- ]+?))?(?:\s*\(UPI|\.|$)", RegexOptions.Compiled), "income"),
    ];

    public SmsParseResult Parse(string sender, string body, DateTimeOffset receivedAt, IReadOnlyList<LearnedTemplateSpec>? templates = null)
    {
        var reasons = new List<string>();
        var drop = SmsPreFilter.DropReason(body);
        var mentions = SmsAmountFinder.Find(body);
        if (drop is not null)
        {
            reasons.Add(drop);
            return Finish("ignored", null, null, null, SmsAccountKeyFinder.Find(sender, body), SmsReferenceFinder.Find(body), body, sender, receivedAt, mentions, null, reasons, null, null);
        }

        // Learned templates (previously reviewed corrections) run before generic inference.
        if (templates is not null)
        {
            foreach (var template in templates.Where(t => t.Enabled))
            {
                if (!SenderMatches(template.SenderPattern, sender)) continue;
                if (!LearnedTemplateCompiler.TryMatch(template.SpecJson, body, out var fields)) continue;
                var amountText = fundsOnlyNumber(fields["amount"]);
                if (!SmsAmountFinder.TryParseMinor(amountText, out var minor)) continue;
                var kind = fields.TryGetValue("kind", out var k) ? SmsKindClassifier.Classify(k) : null;
                return Finish("parsed", kind, minor,
                    fields.TryGetValue("merchant", out var merch) ? CleanMerchant(merch) : null,
                    SmsAccountKeyFinder.Find(sender, body),
                    fields.TryGetValue("reference", out var r) ? r : SmsReferenceFinder.Find(body),
                    body, sender, receivedAt, mentions, template.Id, reasons, fields.TryGetValue("date", out var d) ? d : null, kind);
            }
        }

        foreach (var rule in Rules)
        {
            var match = rule.Pattern.Match(body);
            if (!match.Success) continue;
            if (!SmsAmountFinder.TryParseMinor(match.Groups["amt"].Value, out var minor)) continue;
            var merchant = match.Groups.TryGetValue("merch", out var mg) && mg.Success ? CleanMerchant(mg.Value) : null;
            if (rule.Id == "hdfc-spent-card" && match.Groups["at"].Success) merchant = CleanMerchant(match.Groups["at"].Value);
            var reference = match.Groups.TryGetValue("ref", out var rg) && rg.Success ? rg.Value : SmsReferenceFinder.Find(body);
            var dateText = match.Groups.TryGetValue("date", out var dg) && dg.Success ? dg.Value : null;
            if (match.Groups.TryGetValue("time", out var tg) && tg.Success && dateText is not null) dateText = dateText + " " + tg.Value;
            reasons.Add($"rule:{rule.Id}");
            return Finish("parsed", rule.Kind, minor, merchant, SmsAccountKeyFinder.Find(sender, body), reference,
                body, sender, receivedAt, mentions, null, reasons, dateText, rule.Kind);
        }

        var grounded = mentions.Where(m => m.Grounded).ToList();
        var capturable = SmsPreFilter.IsCapturable(body, mentions);
        if (grounded.Count == 1 && HasDirectionPhrase(body, grounded[0]))
        {
            var kind = SmsKindClassifier.Classify(body);
            reasons.Add("grounded_amount");
            return Finish("parsed", kind == "unknown" ? "expense" : kind, grounded[0].MinorUnits, null,
                SmsAccountKeyFinder.Find(sender, body), SmsReferenceFinder.Find(body),
                body, sender, receivedAt, mentions, null, reasons, null, kind);
        }
        if (grounded.Count > 1)
        {
            reasons.Add("amount_ambiguous");
            return Finish("unknown", SmsKindClassifier.Classify(body), null, null,
                SmsAccountKeyFinder.Find(sender, body), SmsReferenceFinder.Find(body),
                body, sender, receivedAt, mentions, null, reasons, null, null);
        }
        if (mentions.Count > 0 && grounded.Count == 0)
        {
            reasons.Add("amount_not_grounded");
            return Finish(capturable ? "unknown" : "ignored", null, null, null,
                SmsAccountKeyFinder.Find(sender, body), SmsReferenceFinder.Find(body),
                body, sender, receivedAt, mentions, null, reasons, null, null);
        }
        if (capturable)
        {
            reasons.Add("unknown_format");
            return Finish("unknown", null, null, null, SmsAccountKeyFinder.Find(sender, body), SmsReferenceFinder.Find(body),
                body, sender, receivedAt, mentions, null, reasons, null, null);
        }
        reasons.Add("noise");
        return Finish("ignored", null, null, null, SmsAccountKeyFinder.Find(sender, body), SmsReferenceFinder.Find(body),
            body, sender, receivedAt, mentions, null, reasons, null, null);
    }

    private static SmsParseResult Finish(string status, string? kind, long? amount, string? merchant, string? accountKey,
        string? reference, string body, string sender, DateTimeOffset receivedAt, IReadOnlyList<SmsAmountMention> mentions,
        string? templateId, List<string> reasons, string? dateText, string? templateKind)
    {
        var date = dateText is not null && SmsDateFinder.Find(dateText, receivedAt) is { } dm
            ? dm
            : SmsDateFinder.Find(body, receivedAt);
        var precision = date?.Precision ?? "none";
        var txDate = (date?.Value ?? receivedAt).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var fingerprint = SmsFingerprint.For(sender, body, kind ?? templateKind, amount, accountKey, reference, precision, receivedAt);
        return new SmsParseResult(status, kind, amount, "INR", merchant, accountKey, reference, txDate, precision, fingerprint, templateId, reasons);
    }

    private static bool SenderMatches(string? pattern, string sender)
    {
        if (string.IsNullOrWhiteSpace(pattern)) return true;
        var letters = SmsAccountKeyFinder.BankFromSender(sender);
        return sender.Contains(pattern, StringComparison.OrdinalIgnoreCase)
            || letters.Contains(pattern.Trim().ToUpperInvariant(), StringComparison.Ordinal);
    }

    private static string fundsOnlyNumber(string amountText)
    {
        var match = Regex.Match(amountText, @"[0-9][0-9,]*(?:\.[0-9]{1,2})?");
        return match.Success ? match.Value : amountText;
    }

    private static bool HasDirectionPhrase(string body, SmsAmountMention mention)
    {
        var from = Math.Max(0, mention.Start - 64);
        var to = Math.Min(body.Length, mention.Start + mention.Length + 64);
        var window = body[from..to].ToLowerInvariant();
        return new[] { "spent", "debited", "credited", "sent", "paid", "withdrawn", "charged", "received", "refunded", "purchase" }.Any(window.Contains);
    }

    private static string? CleanMerchant(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        var cleaned = Regex.Replace(value.Trim(), @"\s+", " ").Trim(' ', '.', ',', ';', ':');
        if (cleaned.Length == 0 || cleaned.Length > 120) return cleaned.Length == 0 ? null : cleaned[..120];
        return cleaned;
    }
}
