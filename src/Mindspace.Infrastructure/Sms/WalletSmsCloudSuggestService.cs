using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Data;
using Mindspace.Infrastructure.Vault;

namespace Mindspace.Infrastructure.Sms;

public sealed record WalletSmsCloudSuggestion(
    bool Enabled,
    string Reason,
    string? Merchant,
    string? Kind,
    string? Category);

/// <summary>
/// S6 cloud-AI suggestion seam. OFF by default per the approved plan: this
/// service never calls a model, never sends SMS text anywhere, and holds no
/// provider settings. Enabling it later is an explicit owner opt-in that must
/// add its provider, toggle and consent surface separately; parsed-on-device
/// and learned-template paths above remain the default.
/// </summary>
public sealed class WalletSmsCloudSuggestService(VaultAccessContext access)
{
    public const bool CloudAiEnabled = false;

    public Task<WalletSmsCloudSuggestion> SuggestAsync(string sender, string body, CancellationToken ct)
    {
        _ = access.Subject ?? throw new VaultAccessDeniedException();
        _ = sender;
        _ = body;
        _ = ct;
        return Task.FromResult(new WalletSmsCloudSuggestion(
            CloudAiEnabled, "cloud_ai_off", null, null, null));
    }
}
