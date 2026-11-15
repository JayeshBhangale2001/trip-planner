using System.Text.Json;
using Microsoft.AspNetCore.Diagnostics;
using ModelContextProtocol.Protocol;
using TripPlanner.Api;
using TripPlanner.Api.Api;
using TripPlanner.Api.Auth;
using TripPlanner.Api.Mcp;
using TripPlanner.Infrastructure;
using TripPlanner.Infrastructure.Data;
using TripPlanner.Infrastructure.Vault;

var port = Environment.GetEnvironmentVariable("PORT");
var builder = WebApplication.CreateBuilder(args);
if (!string.IsNullOrWhiteSpace(port))
{
    builder.WebHost.UseUrls($"http://0.0.0.0:{port}");
}

builder.Services.AddMosaic(builder.Configuration);
builder.Services.AddHttpContextAccessor();
builder.Services.AddProblemDetails();
builder.Services.ConfigureHttpJsonOptions(options =>
{
    options.SerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
});

builder.Services.AddMcpServer(options =>
{
    options.ServerInfo = new Implementation { Name = "mosaic", Version = "1.0.0" };
    options.ServerInstructions =
        "Mosaic is the user's vault of Obsidian-flavoured Markdown notes and JSON Canvas files. " +
        "The default vault is named Mosaic. Paths are vault-relative and use forward slashes. " +
        "Read a note or canvas before writing it. Prefer edit_note or append_to_note over rewriting a whole note. " +
        "Wikilinks use [[Note]] or [[Note|label]]. Canvas files are JSON Canvas 1.0. " +
        "Do not call any trip, itinerary, or booking tools. Those were removed.";
})
.WithHttpTransport(options => options.Stateless = true)
.AddVaultTools();

var app = builder.Build();

app.UseExceptionHandler(handler => handler.Run(async context =>
{
    var error = context.Features.Get<IExceptionHandlerFeature>()?.Error;
    if (error is VaultConflictException conflict)
    {
        context.Response.StatusCode = StatusCodes.Status409Conflict;
        await context.Response.WriteAsJsonAsync(new { title = conflict.Message, status = 409, path = conflict.Path, revision = conflict.Revision, text = conflict.Text });
        return;
    }

    var (status, title) = error switch
    {
        VaultException => (StatusCodes.Status400BadRequest, error.Message),
        _ => (StatusCodes.Status500InternalServerError, "Something went wrong.")
    };
    context.Response.StatusCode = status;
    await context.Response.WriteAsJsonAsync(new { title, status });
}));

app.UseMiddleware<BearerAuthMiddleware>();

var spaDist = Path.GetFullPath(Path.Combine(app.Environment.ContentRootPath, "..", "..", "web", "trip-planner-ui", "dist", "trip-planner-ui", "browser"));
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
app.MapMcp("/mcp");
app.MapFallback(async context =>
{
    var path = context.Request.Path;
    if (path.StartsWithSegments("/api") || path.StartsWithSegments("/mcp") || path.StartsWithSegments("/healthz"))
    {
        context.Response.StatusCode = StatusCodes.Status404NotFound;
        return;
    }

    var index = app.Environment.IsDevelopment() && File.Exists(Path.Combine(spaDist, "index.html"))
        ? Path.Combine(spaDist, "index.html")
        : Path.Combine(app.Environment.WebRootPath ?? Path.Combine(app.Environment.ContentRootPath, "wwwroot"), "index.html");
    if (!File.Exists(index))
    {
        context.Response.StatusCode = StatusCodes.Status404NotFound;
        await context.Response.WriteAsync("The Mosaic UI has not been built.");
        return;
    }

    context.Response.ContentType = "text/html; charset=utf-8";
    await context.Response.SendFileAsync(index);
});

if (!app.Environment.IsEnvironment("Testing"))
{
    await using var scope = app.Services.CreateAsyncScope();
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    await VaultSchema.EnsureAsync(db);
    await scope.ServiceProvider.GetRequiredService<WelcomeSeeder>().SeedAsync(CancellationToken.None);
}

app.Run();

public partial class Program;
