using System.ComponentModel;
using System.Text.Json;
using Mindspace.Infrastructure.Vault;
using ModelContextProtocol.Server;
namespace Mindspace.Api.Mcp;
[McpServerToolType]
public sealed class DiaryAppTools(VaultService vaults)
{
 [McpServerTool(Name="get_diary_app_recipe",ReadOnly=true,Idempotent=true,Destructive=false,UseStructuredContent=true)]
 [Description("Get the Today/Diary app manifest and empty native database create operations. Does not install or create sample history. Submit the returned operations once with submit_vault_command and a stable key. Existing paths are never overwritten by create operations.")]
 public JsonElement Recipe()=>DataEngine.Run("appStarter",new{});
 [McpServerTool(Name="read_diary_day",ReadOnly=true,Idempotent=true,Destructive=false,UseStructuredContent=true)]
 [Description("Read one local YYYY-MM-DD food diary: serving-scaled calories/macros, dated targets and remaining calories. Empty means no entries, not zero intake. Requires an installed Mindspace.app.json in the approved vault.")]
 public async Task<JsonElement> Read(string date,string? vault=null,CancellationToken cancellationToken=default){var manifest=await Manifest(vault,cancellationToken);var entries=await vaults.ReadAsync(vault,manifest.GetProperty("entries").GetString()!,cancellationToken);var goals=await vaults.ReadAsync(vault,manifest.GetProperty("goals").GetString()!,cancellationToken);return DataEngine.Run("diarySummary",new{entries=entries.Text,goals=goals.Text,date});}
 [McpServerTool(Name="prepare_diary_change",ReadOnly=true,Idempotent=true,Destructive=false,UseStructuredContent=true)]
 [Description("Validate and prepare a food add/edit/delete or dated goal change without writing. change_json: {kind:'add'|'edit',id,food:{date,meal,food,serving,quantity,calories,protein,carbs,fat}}, {kind:'delete',id}, or {kind:'goal',date,nutrients:{calories,protein,carbs,fat}}. Meals: Breakfast/Lunch/Dinner/Snacks. Nutrition is per serving; quantities scale totals. expected_revision is mandatory. Submit returned operation unchanged through submit_vault_command with a stable key; retry the same payload/key and undo through undo_vault_command.")]
 public async Task<JsonElement> Prepare(string change_json,long expected_revision,string? vault=null,CancellationToken cancellationToken=default){var file=await vaults.ReadAsync(vault,"Mindspace.app.json",cancellationToken);var manifest=DataEngine.Run("appManifest",new{source=file.Text});var change=JsonSerializer.Deserialize<JsonElement>(change_json);var goal=change.GetProperty("kind").GetString()=="goal";var data=await vaults.ReadAsync(vault,manifest.GetProperty(goal?"goals":"entries").GetString()!,cancellationToken);if(data.Revision!=expected_revision)throw new VaultConflictException(data.Path,data.Revision,data.Text);return DataEngine.Run("diaryChange",new{manifest=file.Text,source=data.Text,revision=data.Revision,change,now=DateTimeOffset.UtcNow.ToString("O")});}
 private async Task<JsonElement> Manifest(string? vault,CancellationToken ct){var file=await vaults.ReadAsync(vault,"Mindspace.app.json",ct);return DataEngine.Run("appManifest",new{source=file.Text});}
}
