using Mindspace.Infrastructure.Sms;

namespace Mindspace.Tests;

/// <summary>Synthetic fixtures only — no real SMS content anywhere in this file.</summary>
public sealed class SmsParserTests
{
    private static readonly DateTimeOffset Received = new(2026, 12, 20, 10, 0, 0, TimeSpan.FromHours(5.5));
    private static readonly SmsParser Parser = new();

    private static SmsParseResult Parse(string sender, string body) => Parser.Parse(sender, body, Received);

    [Fact]
    public void IdFcCardSpent_ParsesExpenseMerchantAccountAndDate()
    {
        var result = Parse("VM-IDFCBK", "INR 1,250.00 spent on DMART Card ending xx1234 on 20 Dec 2026 at 9:41 AM. Avl credit limit Rs.50,000.00");
        Assert.Equal("parsed", result.Status);
        Assert.Equal("expense", result.Kind);
        Assert.Equal(125000, result.AmountMinor);
        Assert.Equal("DMART", result.Merchant);
        Assert.Equal("IDFC:CARD:1234", result.AccountKey);
        Assert.Equal("2026-12-20", result.TransactionDate);
        Assert.Contains("rule:idfc-card-spent", result.Reasons);
    }

    [Fact]
    public void HdfcSentUpi_ParsesMultilineExpenseWithReference()
    {
        var result = Parse("AD-HDFCBK", "Sent Rs.500.00\nFrom HDFC Bank A/C *9012\nTo SWIGGY\nOn 20/12/2026 09:41\nRef 123456789012\n");
        Assert.Equal("parsed", result.Status);
        Assert.Equal("expense", result.Kind);
        Assert.Equal(50000, result.AmountMinor);
        Assert.Equal("SWIGGY", result.Merchant);
        Assert.Equal("123456789012", result.Reference);
        Assert.Equal("HDFC:ACCOUNT:9012", result.AccountKey);
        Assert.Contains("rule:hdfc-sent-upi", result.Reasons);
    }

    [Fact]
    public void HdfcSpentCard_UsesSecondPrecisionDateAndAtMerchant()
    {
        var result = Parse("AD-HDFCBK", "Spent Rs.2,000.00 On AMAZON Card xx4321 At AMAZON.IN On 2026-12-20:09:41:22");
        Assert.Equal("parsed", result.Status);
        Assert.Equal(200000, result.AmountMinor);
        Assert.Equal("AMAZON.IN", result.Merchant);
        Assert.Equal("2026-12-20", result.TransactionDate);
        Assert.Equal("second", result.DatePrecision);
    }

    [Fact]
    public void HdfcDebitCard_ParsesExpense()
    {
        var result = Parse("AD-HDFCBK", "Spent Rs.300.00 From HDFC Bank Card x7788 At CAFE");
        Assert.Equal("parsed", result.Status);
        Assert.Equal("expense", result.Kind);
        Assert.Equal(30000, result.AmountMinor);
        Assert.Equal("HDFC:CARD:7788", result.AccountKey);
    }

    [Fact]
    public void HdfcCreditAlert_ParsesIncomeFromVpa()
    {
        var result = Parse("AD-HDFCBK", "Credit Alert! Credited Rs.25,000.00 from VPA ramesh@okhdfc (UPI)");
        Assert.Equal("parsed", result.Status);
        Assert.Equal("income", result.Kind);
        Assert.Equal(2500000, result.AmountMinor);
    }

    [Fact]
    public void IdFcRepayment_ParsesAsRepaymentNotExpense()
    {
        var result = Parse("VM-IDFCBK", "Thank you for payment of Rs.5,000.00 towards IDFC FIRST Credit Card on 20 Dec 2026");
        Assert.Equal("parsed", result.Status);
        Assert.Equal("repayment", result.Kind);
        Assert.Equal(500000, result.AmountMinor);
        Assert.Contains("rule:idfc-repayment", result.Reasons);
    }

    [Fact]
    public void AutoPayMandate_ParsesAsExpense()
    {
        var result = Parse("VM-IDFCBK", "AutoPay of Rs.1,499.00 debited towards NETFLIX from your card ending 1234");
        Assert.Equal("parsed", result.Status);
        Assert.Equal("expense", result.Kind);
        Assert.Equal(149900, result.AmountMinor);
    }

    [Theory]
    [InlineData("Your OTP is 482913. Do not share it with anyone. Rs.500.00 spent at STORE")]
    [InlineData("Available balance is Rs.10,000.00 in your account ending 9012")]
    [InlineData("You have used 80% of the limit on your credit card. Total limit Rs.50,000.00")]
    [InlineData("Transaction declined: Rs.500.00 at STORE. Please retry")]
    [InlineData("Reminder: payment due Rs.5,000.00 by 25 Dec 2026. Minimum amount due Rs.500.00")]
    public void NoiseAndNonTransactions_AreIgnored(string body)
    {
        var result = Parse("AD-HDFCBK", body);
        Assert.Equal("ignored", result.Status);
        Assert.Null(result.AmountMinor);
    }

    [Fact]
    public void AmountEqualToBalance_NeverBecomesTheAmount()
    {
        var result = Parse("AD-HDFCBK", "Rs.1,000.00 spent at STORE. Balance: Rs.9,000.00");
        Assert.Equal("unknown", result.Status);
        Assert.Null(result.AmountMinor);
        Assert.Contains("amount_not_grounded", result.Reasons);
    }

    [Fact]
    public void UnknownFormat_IsCapturedWithoutAnInventedAmount()
    {
        var result = Parse("ACMEBK", "Rs.777.00 is mentioned in this long notification from Acme Bank about your account activity and the purchase was completed using your card ending 1234 yesterday");
        Assert.Equal("unknown", result.Status);
        Assert.Null(result.AmountMinor);
        Assert.Contains("unknown_format", result.Reasons);
    }

    [Fact]
    public void TwoGroundedAmounts_AreAmbiguous()
    {
        var result = Parse("AD-HDFCBK", "Rs.100.00 received and Rs.200.00 spent today at store");
        Assert.Equal("unknown", result.Status);
        Assert.Null(result.AmountMinor);
        Assert.Contains("amount_ambiguous", result.Reasons);
    }

    [Fact]
    public void DatelessSms_UsesReceiptDate()
    {
        var result = Parse("AD-HDFCBK", "Spent Rs.150.00 at CAFE");
        Assert.Equal("parsed", result.Status);
        Assert.Equal(15000, result.AmountMinor);
        Assert.Equal("2026-12-20", result.TransactionDate);
        Assert.Equal("none", result.DatePrecision);
    }

    [Fact]
    public void ReferenceBearingFingerprint_IsStableAcrossReceiptTimes()
    {
        const string body = "Sent Rs.500.00\nFrom HDFC Bank A/C *9012\nTo SWIGGY\nOn 20/12/2026 09:41\nRef 123456789012\n";
        var first = Parse("AD-HDFCBK", body);
        var second = Parser.Parse("AD-HDFCBK", body, Received.AddDays(3));
        Assert.False(string.IsNullOrWhiteSpace(first.Reference));
        Assert.Equal(first.Fingerprint, second.Fingerprint);
    }

    [Fact]
    public void NormalizedBodyFingerprint_IgnoresCaseAndWhitespace()
    {
        var first = Parse("AD-HDFCBK", "Spent Rs.150.00 at CAFE on 20/12/2026");
        var second = Parse("AD-HDFCBK", "  spent   rs.150.00  at cafe on 20/12/2026 ");
        Assert.Equal(first.Fingerprint, second.Fingerprint);
    }

    [Fact]
    public void LearnedTemplate_CompilesAndMatchesAVariant()
    {
        const string example = "ACME: You paid Rs.999.00 to ZERODHA on 20/12/2026 ref ZP9988";
        var spec = LearnedTemplateCompiler.Compile(new Dictionary<string, string>
        {
            ["amount"] = "Rs.999.00",
            ["merchant"] = "ZERODHA",
            ["date"] = "20/12/2026",
            ["reference"] = "ZP9988",
        }, example);
        Assert.True(LearnedTemplateCompiler.TryMatch(spec, "ACME: You paid Rs.450.00 to GROWW on 21/12/2026 ref ZP7711", out var fields));
        Assert.Equal("Rs.450.00", fields["amount"]);
        Assert.Equal("GROWW", fields["merchant"]);
        Assert.Equal("ZP7711", fields["reference"]);

        var parsed = Parser.Parse("ACME-BANK", "ACME: You paid Rs.450.00 to GROWW on 21/12/2026 ref ZP7711", Received,
            [new LearnedTemplateSpec("tpl-1", "ACME", spec, true)]);
        Assert.Equal("parsed", parsed.Status);
        Assert.Equal(45000, parsed.AmountMinor);
        Assert.Equal("GROWW", parsed.Merchant);
        Assert.Equal("tpl-1", parsed.TemplateId);
    }

    [Fact]
    public void LearnedTemplate_RefusesAmbiguousOrAmountlessSpecs()
    {
        Assert.Throws<InvalidOperationException>(() => LearnedTemplateCompiler.Compile(
            new Dictionary<string, string> { ["merchant"] = "STORE" },
            "ACME paid STORE at STORE"));
        Assert.Throws<InvalidOperationException>(() => LearnedTemplateCompiler.Compile(
            new Dictionary<string, string> { ["amount"] = "Rs.100.00", ["merchant"] = "STORE" },
            "Rs.100.00 at STORE and again STORE"));
    }

    [Fact]
    public void AmountFinder_GroundingAndMinorUnits()
    {
        Assert.True(SmsAmountFinder.TryParseMinor("1,250.00", out var minor));
        Assert.Equal(125000, minor);
        var mentions = SmsAmountFinder.Find("Balance Rs.9,000.00 in your savings account at the branch office. Spent Rs.10.00 at CAFE");
        Assert.Equal(2, mentions.Count);
        Assert.False(mentions[0].Grounded);
        Assert.True(mentions[1].Grounded);
    }
}
