using System.ComponentModel;
using System.Text.Json;
using Mindspace.Infrastructure.Vault;
using ModelContextProtocol.Server;

namespace Mindspace.Api.Mcp;

[McpServerToolType]
public sealed class CalculationTools(VaultService vaults)
{
    [McpServerTool(Name = "preview_calculation", ReadOnly = true, Idempotent = true, Destructive = false, UseStructuredContent = true)]
    [Description("Preview one mindspace-js-1 calculation. Declared input names must match inputs_json. clock is a UTC timestamp and seed selects the random sequence. The result is JSON-compatible text. This does not write the vault or replace formulas. A loop, recursion, or large allocation stops with an error and leaves the source unchanged.")]
    public async Task<CalculationPreview> Preview(string source, string inputs_json = "{}", string input_names = "", string? clock = null, int seed = 1, string? path = null, string? vault = null, CancellationToken cancellationToken = default)
    {
        await vaults.OpenAsync(vault, cancellationToken);
        if (!string.IsNullOrWhiteSpace(path))
        {
            var file = await vaults.ReadAsync(vault, path, cancellationToken);
            var definition = CalculationRuntime.ParseDefinition(file.Text ?? "");
            source = definition.Source;
            input_names = string.Join(",", definition.Inputs);
        }
        var names = input_names.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        return CalculationRuntime.Preview(source, inputs_json, clock, seed, names);
    }

    [McpServerTool(Name = "write_calculation", Destructive = true, UseStructuredContent = true)]
    [Description("Save a calculation definition. definition_json contains version 1, kind mindspace-calculation, id, name, runtime mindspace-js-1, input names, and source. The source is stored and is not executed. Pass expected_revision when replacing a file. Formulas remain the default calculation language.")]
    public async Task<object> Write(string path, string definition_json, long? expected_revision = null, string? vault = null, CancellationToken cancellationToken = default)
    {
        if (!path.EndsWith(".calculation.json", StringComparison.OrdinalIgnoreCase)) throw new ModelContextProtocol.McpException("Calculation paths end in .calculation.json.");
        var definition = CalculationRuntime.ParseDefinition(definition_json);
        var stored = JsonSerializer.Serialize(new { version = 1, kind = "mindspace-calculation", id = definition.Id, name = definition.Name, runtime = CalculationRuntime.RuntimeId, inputs = definition.Inputs, source = definition.Source });
        var file = await vaults.WriteTextAsync(vault, path, stored, null, expected_revision, expected_revision is null, cancellationToken);
        return new { file.Path, file.Revision, runtime = CalculationRuntime.RuntimeId, executed = false };
    }
}
