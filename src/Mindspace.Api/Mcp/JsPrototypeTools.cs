using System.ComponentModel;
using Mindspace.Infrastructure.Vault;
using ModelContextProtocol.Server;

namespace Mindspace.Api.Mcp;

[McpServerToolType]
public sealed class JsPrototypeTools(VaultService vaults)
{
    [McpServerTool(Name = "inspect_js_prototype", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Run the fixed JavaScript containment fixtures. This does not accept author source, does not write vault files, and does not replace the formula engine. A passing report only says the prototype stopped the bundled fixtures.")]
    public async Task<PrototypeReport> Inspect(string? vault = null, CancellationToken cancellationToken = default)
    {
        await vaults.OpenAsync(vault, cancellationToken);
        return JsPrototype.RunFixtures();
    }
}
