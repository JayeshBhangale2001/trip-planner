using System.ComponentModel;
using System.Text.Json;
using Mindspace.Infrastructure.Vault;
using ModelContextProtocol.Server;

namespace Mindspace.Api.Mcp;

[McpServerToolType]
public sealed class CommandTools(CommandService commands)
{
    [McpServerTool(Name = "submit_vault_command", Destructive = true, UseStructuredContent = true)]
    [Description("Run one explicit command that creates, updates, appends, trashes, or restores up to 20 files in a single transaction. Supply a stable idempotency key. The same key and input returns the original receipt. A different input is rejected. A revision conflict writes nothing. Defining a button does not run it.")]
    public Task<CommandResult> Submit(string key, string operations_json, string? vault = null, CancellationToken cancellationToken = default)
        => commands.Submit(vault, key, JsonSerializer.Deserialize<List<CommandOperation>>(operations_json, McpJson.Serializer) ?? [], cancellationToken);

    [McpServerTool(Name = "list_vault_commands", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("List this actor's recent command receipts for the vault. Receipts keep the files each command wrote. They do not execute actions.")]
    public Task<IReadOnlyList<CommandResult>> List(string? vault = null, CancellationToken cancellationToken = default)
        => commands.List(vault, cancellationToken);

    [McpServerTool(Name = "undo_vault_command", Destructive = true, UseStructuredContent = true)]
    [Description("Undo one command receipt. Every file it changed must still be at the revision the receipt recorded, or nothing is written. Repeating the undo returns the same receipt.")]
    public Task<CommandResult> Undo(string key, string? vault = null, CancellationToken cancellationToken = default)
        => commands.Undo(vault, key, cancellationToken);

    [McpServerTool(Name = "list_vault_trash", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("List recoverable trashed files for this vault. Restoring an occupied path is a separate command and does not overwrite the file that is there.")]
    public Task<IReadOnlyList<CommandTrashItem>> Trash(string? vault = null, CancellationToken cancellationToken = default)
        => commands.Trash(vault, cancellationToken);
}
