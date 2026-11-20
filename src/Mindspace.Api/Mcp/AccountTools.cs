using System.ComponentModel;
using Microsoft.EntityFrameworkCore;
using ModelContextProtocol;
using ModelContextProtocol.Server;
using Mindspace.Infrastructure.Auth;
using Mindspace.Infrastructure.Data;
using Mindspace.Infrastructure.Vault;
using System.Text.Json.Serialization;

namespace Mindspace.Api.Mcp;

[McpServerToolType]
public sealed class AccountTools(VaultAccessContext access, VaultSharingService shares, AppDbContext db, IHttpContextAccessor http, TokenService tokens)
{
    [McpServerTool(Name = "get_profile", ReadOnly = true, Idempotent = true, Destructive = false, OpenWorld = false, UseStructuredContent = true)]
    [McpMeta("openai/profile", true)]
    [Description("Identify the account represented by this connection. Does not accept a user selector.")]
    public Profile GetProfile()
    {
        var actor = Mindspace.Api.Auth.BearerAuthMiddleware.GetActor(http.HttpContext!);
        if (string.IsNullOrWhiteSpace(actor.Subject)) throw new McpException("Account sign-in is required for a profile.");
        return new(actor.Subject, actor.Name, actor.Email);
    }
    public sealed record Profile([property: JsonPropertyName("id")] string Id, [property: JsonPropertyName("name")] string Name, [property: JsonPropertyName("email"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Email);

    [McpServerTool(Name = "list_vault_sharing", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("List members and outstanding invitations. Requires ownership and management permission.")]
    public Task<VaultShares> ListSharing(string vault, CancellationToken cancellationToken = default) => shares.ListAsync(vault, cancellationToken);
    [McpServerTool(Name = "invite_vault_member", Destructive = false, UseStructuredContent = true)]
    [Description("Invite an email address as viewer or editor. Owner only; returns the invitation code for the recipient.")]
    public Task<NewVaultInvite> Invite(string vault, string email, string role, CancellationToken cancellationToken = default) => shares.InviteAsync(vault, email, role, cancellationToken);
    [McpServerTool(Name = "accept_vault_invitation", Destructive = false, UseStructuredContent = true)]
    [Description("Accept an invitation for this account. A delegated connection must reconnect and select the newly joined vault before using it.")]
    public async Task<object> Accept(string code, CancellationToken cancellationToken = default)
    {
        access.RequireScope("vault:manage"); var vault = await shares.AcceptAsync(code, cancellationToken); return new { name = vault.Name, displayName = vault.DisplayName };
    }
    [McpServerTool(Name = "revoke_vault_invitation", Idempotent = true, Destructive = true, UseStructuredContent = true)]
    [Description("Revoke an outstanding vault invitation. Owner only.")]
    public async Task<object> RevokeInvite(string vault, Guid id, CancellationToken cancellationToken = default) { await shares.RevokeInviteAsync(vault, id, cancellationToken); return new { revoked = true }; }
    [McpServerTool(Name = "remove_vault_member", Idempotent = true, Destructive = true, UseStructuredContent = true)]
    [Description("Remove a shared-vault member. Owner only; access ends on subsequent requests.")]
    public async Task<object> RemoveMember(string vault, string subject, CancellationToken cancellationToken = default) { await shares.RevokeMemberAsync(vault, subject, cancellationToken); return new { revoked = true }; }
    [McpServerTool(Name = "list_connections", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("List this account's connected applications without exposing credentials.")]
    public async Task<object> Connections(CancellationToken cancellationToken = default) { if (access.Subject is null) throw new McpException("Account required."); return await db.OAuthGrants.AsNoTracking().Where(g => g.Subject == access.Subject && g.RevokedAt == null && g.CodeUsed).Select(g => new { g.Id, g.ClientId, g.Scope, g.CreatedAt, g.RefreshExpiresAt }).ToListAsync(cancellationToken); }
    [McpServerTool(Name = "disconnect_current_connection", Idempotent = true, Destructive = true, UseStructuredContent = true)]
    [Description("Revoke this ChatGPT connection and its access/refresh credentials. Requires confirm=true. Reconnect to use tools again.")]
    public async Task<object> Disconnect(bool confirm, CancellationToken cancellationToken = default) { if (!confirm || access.GrantId is null) throw new McpException("An OAuth connection and confirm=true are required."); await db.OAuthGrants.Where(g => g.Id == access.GrantId && g.Subject == access.Subject).ExecuteUpdateAsync(s => s.SetProperty(g => g.RevokedAt, DateTimeOffset.UtcNow), cancellationToken); return new { disconnected = true }; }
    [McpServerTool(Name = "list_server_tokens", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("List legacy server tokens. Server administrators only; personal ChatGPT connections cannot administer server tokens.")]
    public Task<IReadOnlyList<TokenListItem>> ListTokens(CancellationToken cancellationToken = default) { RequireAdmin(); return tokens.ListAsync(cancellationToken); }
    [McpServerTool(Name = "create_server_token", Destructive = true, UseStructuredContent = true)]
    [Description("Create a legacy server token. Server administrators only. The token is returned once; never use it for per-user account linking.")]
    public Task<CreatedToken> CreateToken(string name, int? expires_in_days = null, CancellationToken cancellationToken = default) { RequireAdmin(); return tokens.MintAsync(name, expires_in_days, cancellationToken); }
    [McpServerTool(Name = "revoke_server_token", Destructive = true, Idempotent = true, UseStructuredContent = true)]
    [Description("Revoke a legacy server token. Server administrators only.")]
    public Task<bool> RevokeToken(Guid id, CancellationToken cancellationToken = default) { RequireAdmin(); return tokens.RevokeAsync(id, cancellationToken); }
    [McpServerTool(Name = "disconnect_connection", Idempotent = true, Destructive = true, UseStructuredContent = true)]
    [Description("Revoke one of this account's connections by ID. Requires management permission and confirm=true. Cannot revoke another user's connection.")]
    public async Task<object> DisconnectOther(Guid id, bool confirm, CancellationToken cancellationToken = default) { access.RequireScope("vault:manage"); if (!confirm || access.Subject is null) throw new McpException("An account and confirm=true are required."); await db.OAuthGrants.Where(g => g.Id == id && g.Subject == access.Subject).ExecuteUpdateAsync(s => s.SetProperty(g => g.RevokedAt, DateTimeOffset.UtcNow), cancellationToken); return new { disconnected = true }; }
    private void RequireAdmin() { if (Mindspace.Api.Auth.BearerAuthMiddleware.GetActor(http.HttpContext!).IsAdmin != true) throw new McpException("Server administrator access required."); }
}
