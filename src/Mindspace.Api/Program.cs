using Mindspace.Api.OAuth;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.RateLimiting;
using System.Text.Json;
using Microsoft.AspNetCore.Diagnostics;
using ModelContextProtocol.Protocol;
using Mindspace.Api;
using Mindspace.Api.Api;
using Mindspace.Api.Auth;
using Mindspace.Api.Mcp;
using Mindspace.Infrastructure;
using Mindspace.Infrastructure.Data;
using Mindspace.Infrastructure.Connectors;
using Mindspace.Infrastructure.Vault;

var port = Environment.GetEnvironmentVariable("PORT");
var builder = WebApplication.CreateBuilder(args);
if (!string.IsNullOrWhiteSpace(port))
{
    builder.WebHost.UseUrls($"http://0.0.0.0:{port}");
}

builder.Services.AddMindspace(builder.Configuration);
builder.Services.AddDataProtection();
builder.Services.AddHttpClient<SharedAuthApi>(client => client.Timeout = TimeSpan.FromSeconds(
        Math.Clamp(builder.Configuration.GetValue("SharedAuth:TimeoutSeconds", 90), 10, 180)))
    .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false });
builder.Services.AddMemoryCache();
builder.Services.AddScoped<ContentService>();
builder.Services.AddScoped<DocumentPromotionService>();
builder.Services.AddScoped<DatabaseBulkService>();
builder.Services.AddScoped<ComponentLibraryService>();
builder.Services.AddScoped<ComponentBridgeService>();
builder.Services.AddScoped<AppCompositionService>();
builder.Services.AddScoped<AppDefinitionService>();
builder.Services.AddScoped<AppFileService>();
builder.Services.AddScoped<StyleService>();
builder.Services.AddScoped<PreviewService>();
builder.Services.AddScoped<AppRegistryService>();
builder.Services.AddSingleton(new VaultIndexStore(Environment.GetEnvironmentVariable("MINDSPACE_INDEX_DIR") ?? Path.Combine(Path.GetTempPath(), "mindspace-index")));
builder.Services.AddScoped<VaultIndexService>();
builder.Services.AddScoped<CommandService>();
builder.Services.AddScoped<AiMapService>();
builder.Services.AddHttpClient("map-ai", c => c.Timeout = TimeSpan.FromSeconds(90));
builder.Services.AddHttpClient("fitness-nutrition", c => c.Timeout = TimeSpan.FromSeconds(12));
builder.Services.AddHttpClient<WalletBudgetbakersClient>(c => { c.BaseAddress = new Uri(WalletBudgetbakersClient.DefaultBaseAddress); c.Timeout = TimeSpan.FromSeconds(30); });
builder.Services.AddScoped<OAuthService>();
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddPolicy("account-auth", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 60, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    options.AddPolicy("fitness-external", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 20, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    options.AddPolicy("sms-ingest", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 300, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
});
builder.Services.AddHttpContextAccessor();
builder.Services.AddProblemDetails();
builder.Services.AddCors(options =>
{
    options.AddPolicy("capacitor", policy =>
    {
        policy.SetIsOriginAllowed(CapacitorCors.IsAllowed)
            .AllowAnyHeader()
            .AllowAnyMethod()
            .WithExposedHeaders("X-Revision", "ETag");
    });
});
builder.Services.ConfigureHttpJsonOptions(options =>
{
    options.SerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
});

builder.Services.AddMcpServer(options =>
{
    options.ServerInfo = new Implementation { Name = "mindspace", Version = "1.0.0" };
    options.ServerInstructions =
        "Mindspace is the user's vault of Obsidian-flavoured Markdown notes and JSON Canvas files. " +
        "Account connections default to the personal vault when it was approved. Always call list_vaults and use its stable name keys, not editable display names. Paths are vault-relative and use forward slashes. " +
        "Read a note or canvas before writing it. Prefer edit_note or append_to_note over rewriting a whole note. " +
        "Wikilinks use [[Note]] or [[Note|label]]. Canvas files are JSON Canvas 1.0. " +
        "Pass vault explicitly when selecting a workspace. Account connections can access only approved vaults and current sharing roles. Create one with create_vault before using a new name. "
        + "Database tools support all property/view/template definitions and the same bounded formula, rollup, CSV and inline-field engine as the editor. Use read_database before revision-checked updates. "
        + "Pages, blocks, icons/covers and linked database embeds are Markdown/frontmatter: use read_note and edit_note/write_note. Canvas tools use JSON Canvas. File tools cover attachments, folders, snapshots and ZIP import/export. Sharing tools require ownership plus management scope. " +
        "Personal page/date reminders use list_reminders, save_reminder, dismiss_reminder and delete_reminder. They require an account and notify on the user devices. " +
        "import_files adds notes and attachments. delete_vault requires confirm set to true.";
})
.WithHttpTransport(options => options.Stateless = true)
.AddVaultTools();

var app = builder.Build();

app.UseExceptionHandler(handler => handler.Run(async context =>
{
    var error = context.Features.Get<IExceptionHandlerFeature>()?.Error;
    if (error is OAuthFailure oauthError) {
        context.Response.StatusCode = oauthError.Message == "access_denied" ? 403 : 400;
        context.Response.Headers.CacheControl = "no-store";
        await context.Response.WriteAsJsonAsync(new { error = oauthError.Message });
        return;
    }
    if (error is VaultConflictException conflict)
    {
        context.Response.StatusCode = StatusCodes.Status409Conflict;
        await context.Response.WriteAsJsonAsync(new { title = conflict.Message, status = 409, path = conflict.Path, revision = conflict.Revision, text = conflict.Text });
        return;
    }

    var (status, title) = error switch
    {
        VaultNotFoundException => (StatusCodes.Status404NotFound, error.Message),
        VaultExistsException => (StatusCodes.Status409Conflict, error.Message),
        VaultAccessDeniedException => (StatusCodes.Status403Forbidden, error.Message),
        VaultException => (StatusCodes.Status400BadRequest, error.Message),
        _ => (StatusCodes.Status500InternalServerError, "Something went wrong.")
    };
    context.Response.StatusCode = status;
    await context.Response.WriteAsJsonAsync(new { title, status });
}));

app.UseRouting();
app.UseCors("capacitor");
app.UseRateLimiter();
app.UseMiddleware<BearerAuthMiddleware>();

var spaDist = Path.GetFullPath(Path.Combine(app.Environment.ContentRootPath, "..", "..", "web", "mindspace-ui", "dist", "mindspace-ui", "browser"));
if (app.Environment.IsDevelopment() && Directory.Exists(spaDist))
{
    var files = new Microsoft.Extensions.FileProviders.PhysicalFileProvider(spaDist);
    app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = files });
    app.UseStaticFiles(new StaticFileOptions { FileProvider = files });
}
else
{
    app.UseDefaultFiles();
    app.UseStaticFiles();
}

app.MapGet("/healthz", async (AppDbContext db, IHostEnvironment env, CancellationToken ct) =>
{
    if (env.IsEnvironment("Testing")) return Results.Ok(new { status = "ok" });
    var connected = await db.Database.CanConnectAsync(ct);
    return connected ? Results.Ok(new { status = "ok" }) : Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
});

app.MapVaultEndpoints();
app.MapIndexEndpoints();
app.MapCommandEndpoints();
app.MapJsPrototypeEndpoints();
app.MapCalculationEndpoints();
app.MapReminderEndpoints();
app.MapAutomationEndpoints();
app.MapConnectorEndpoints();
app.MapSmsIngestEndpoints();
app.MapFitnessEndpoints();
app.MapContentEndpoints();
app.MapPost("/api/components/action", (ComponentActionRequest r, ComponentLibraryService s, CancellationToken ct) => s.Action(r.Path,r.ActionId,r.ExpectedRevision,r.IdempotencyKey,r.InputsJson,r.TargetExpectedRevision,r.Vault,ct));
app.MapGet("/api/components", (string? vault, ComponentLibraryService s, CancellationToken ct) => s.List(vault, ct));
app.MapPost("/api/apps/relations/options", (AppRelationOptionsRequest r, AppCompositionService s, CancellationToken ct) => s.RelationOptions(r.Action,r.Property,r.State?.GetRawText()??"{}",r.Search??"",r.Page,r.Vault,r.AppPath,ct));
app.MapPost("/api/apps/files/options", (AppFileOptionsRequest r, AppFileService s, CancellationToken ct) => s.Options(r.Action,r.Property,r.Search??"",r.Page,r.Vault,r.AppPath,ct));
app.MapPost("/api/apps/files/upload", (AppFileUploadRequest r, AppFileService s, CancellationToken ct) => s.Upload(r.Action,r.Property,r.AppRevision,r.Name,r.Base64,r.Vault,r.AppPath,ct));
app.MapPost("/api/apps/query", (AppCompositionQueryRequest r, AppCompositionService s, CancellationToken ct) => s.Query(r.Query,r.State?.GetRawText()??"{}",r.RecordId,r.Vault,r.AppPath,ct));
app.MapPost("/api/apps/components/prepare", (AppDefinitionRequest r, AppDefinitionService s, CancellationToken ct) => s.Prepare(r.Path,r.Source,r.AppRevision,r.ExpectedRevision,r.Vault,r.AppPath,ct));
app.MapPost("/api/apps/components/promote", (AppDefinitionPromotionRequest r, AppDefinitionService s, CancellationToken ct) => s.Promote(r.Node,r.Path,r.Id,r.Name,r.AppRevision,r.Vault,r.AppPath,ct));
app.MapGet("/api/apps/components", (string? vault, AppDefinitionService s, CancellationToken ct) => s.List(vault,ct));
app.MapPost("/api/apps/actions/prepare", (AppActionRequest r, AppCompositionService s, CancellationToken ct) => s.PrepareSequence(r.Change,r.AppRevision,r.DataRevision,r.Vault,r.AppPath,ct));
app.MapPost("/api/apps/records/prepare", (AppRecordRequest r, AppCompositionService s, CancellationToken ct) => s.PrepareRecord(r.Change,r.AppRevision,r.DataRevision,r.Vault,r.AppPath,ct));
app.MapPost("/api/apps/structure/prepare", (AppStructureRequest r, AppCompositionService s, CancellationToken ct) => s.Structure(r.Edit,r.ExpectedRevision,r.Vault,r.AppPath,ct));
app.MapPost("/api/apps/composition/prepare", (AppCompositionRequest r, AppCompositionService s, CancellationToken ct) => s.Prepare(r.Source,r.ExpectedRevision,r.Vault,r.AppPath,ct));
app.MapGet("/api/apps/styles", (string? vault, StyleService s, CancellationToken ct) => s.Read(vault, ct));
app.MapPost("/api/apps/styles/prepare", (StylePrepareRequest r, StyleService s, CancellationToken ct) => s.Prepare(r.Source, r.ExpectedRevision, r.Vault, ct));
app.MapPost("/api/apps/preview", (PreviewRequest r, PreviewService s, CancellationToken ct) => s.Preview(r.Target, r.Path, r.Vault, ct));
app.MapPost("/api/apps/preview/share", (PreviewShareRequest r, PreviewService s, CancellationToken ct) => s.Share(r.Id, r.Now, r.Target, r.Path, r.Share, r.Vault, ct));
app.MapPost("/api/components/write", (ComponentWriteRequest r, ComponentLibraryService s, CancellationToken ct) => s.Write(r.Path,r.Source,r.ExpectedRevision,r.Vault,ct));
app.MapPost("/api/components/bridge/read", (ComponentBridgeReadRequest r, ComponentBridgeService s, CancellationToken ct) => s.ReadAsync(r, ct));
app.MapPost("/api/components/bridge/action", (ComponentBridgeReadRequest r, ComponentBridgeService s, CancellationToken ct) => s.ActionAsync(r, ct));
app.MapPost("/api/components/bridge/query", (ComponentBridgeReadRequest r, ComponentBridgeService s, CancellationToken ct) => s.QueryAsync(r, ct));
app.MapPost("/api/components/bridge/subscribe", (ComponentBridgeReadRequest r, ComponentBridgeService s, CancellationToken ct) => s.SubscribeAsync(r, ct));
app.MapSharedAuthEndpoints();
app.MapVaultSharingEndpoints();
app.MapOAuthEndpoints();
app.MapMcp("/mcp");
// MapFallback skips paths that look like files, so /v/Mindspace/Welcome.md needs its own route.
app.MapGet("/v/{**rest}", ServeSpa);
app.MapFallback(ServeSpa);

static async Task ServeSpa(HttpContext context)
{
    var path = context.Request.Path;
    if (path.StartsWithSegments("/api") || path.StartsWithSegments("/mcp") || path.StartsWithSegments("/healthz"))
    {
        context.Response.StatusCode = StatusCodes.Status404NotFound;
        return;
    }

    var environment = context.RequestServices.GetRequiredService<IWebHostEnvironment>();
    var devDist = Path.GetFullPath(Path.Combine(environment.ContentRootPath, "..", "..", "web", "mindspace-ui", "dist", "mindspace-ui", "browser", "index.html"));
    var index = environment.IsDevelopment() && File.Exists(devDist)
        ? devDist
        : Path.Combine(environment.WebRootPath ?? Path.Combine(environment.ContentRootPath, "wwwroot"), "index.html");
    if (!File.Exists(index))
    {
        context.Response.StatusCode = StatusCodes.Status404NotFound;
        await context.Response.WriteAsync("The Mindspace UI has not been built.");
        return;
    }

    context.Response.ContentType = "text/html; charset=utf-8";
    await context.Response.SendFileAsync(index);
}

if (!app.Environment.IsEnvironment("Testing"))
{
    await using var scope = app.Services.CreateAsyncScope();
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    await VaultSchema.EnsureAsync(db);
    await scope.ServiceProvider.GetRequiredService<WelcomeSeeder>().SeedAsync(CancellationToken.None);
}

app.Run();

public partial class Program;

public sealed record ComponentWriteRequest(string Path,string Source,long? ExpectedRevision,string? Vault);

public sealed record ComponentActionRequest(string Path,string ActionId,long ExpectedRevision,string IdempotencyKey,string InputsJson,long? TargetExpectedRevision,string? Vault);

public sealed record AppCompositionRequest(string Source,long ExpectedRevision,string? Vault,string? AppPath=null);

public sealed record AppRecordRequest(System.Text.Json.JsonElement Change,long AppRevision,long DataRevision,string? Vault,string? AppPath=null);

public sealed record AppCompositionQueryRequest(string Query,System.Text.Json.JsonElement? State,string? RecordId,string? Vault,string? AppPath=null);

public sealed record AppRelationOptionsRequest(string Action,string Property,System.Text.Json.JsonElement? State,string? Search,int Page,string? Vault,string? AppPath=null);

public sealed record AppFileOptionsRequest(string Action,string Property,string? Search,int Page,string? Vault,string? AppPath=null);
public sealed record AppFileUploadRequest(string Action,string Property,long AppRevision,string Name,string Base64,string? Vault,string? AppPath=null);

public sealed record AppActionRequest(System.Text.Json.JsonElement Change,long AppRevision,long? DataRevision,string? Vault,string? AppPath=null);

public sealed record AppDefinitionRequest(string Path,string Source,long AppRevision,long? ExpectedRevision,string? Vault,string? AppPath=null);
public sealed record AppDefinitionPromotionRequest(string Node,string Path,string Id,string Name,long AppRevision,string? Vault,string? AppPath=null);

public sealed record AppStructureRequest(JsonElement Edit,long ExpectedRevision,string? Vault,string? AppPath=null);
public sealed record StylePrepareRequest(string Source,long? ExpectedRevision,string? Vault);
public sealed record PreviewRequest(string Target,string? Path,string? Vault);
public sealed record PreviewShareRequest(string Id,string Now,string Target,string? Path,bool Share,string? Vault);
