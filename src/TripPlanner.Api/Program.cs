using System.Text.Json;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.EntityFrameworkCore;
using ModelContextProtocol.Protocol;
using TripPlanner.Api;
using TripPlanner.Api.Auth;
using TripPlanner.Api.Mcp;
using TripPlanner.Api.Realtime;
using TripPlanner.Infrastructure;
using TripPlanner.Infrastructure.Data;
using TripPlanner.Infrastructure.Seed;
using TripPlanner.Infrastructure.Trips;

var port = Environment.GetEnvironmentVariable("PORT");
var builder = WebApplication.CreateBuilder(args);
if (!string.IsNullOrWhiteSpace(port))
{
    builder.WebHost.UseUrls($"http://0.0.0.0:{port}");
}

builder.Services.AddTripPlanner(builder.Configuration);
builder.Services.AddHttpContextAccessor();
builder.Services.AddSignalR();
builder.Services.AddSingleton<ITripChangeNotifier, SignalRTripChangeNotifier>();
builder.Services.AddProblemDetails();
builder.Services.ConfigureHttpJsonOptions(options =>
{
    options.SerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
});

builder.Services.AddMcpServer(options =>
{
    options.ServerInfo = new Implementation { Name = "trip-planner", Version = "0.1.0" };
    options.ServerInstructions =
        "Trip Planner is the user's system of record for trips. Call list_trips or search before create_trip. Read with get_trip before writing. Every write needs a unique idempotency_key. Fields the user edited are protected: a write may come back as suggested, not applied. Tell the user and do not retry that field. Prices are INR unless stated. This traveller books operator tour packages, not trains or buses. Use build_map_links instead of hand-writing Google Maps URLs; links split after 10 stops.";
})
.WithHttpTransport(options => options.Stateless = true)
.AddTripPlannerTools();

var app = builder.Build();

app.UseExceptionHandler(handler => handler.Run(async context =>
{
    var error = context.Features.Get<IExceptionHandlerFeature>()?.Error;
    var (status, title) = error switch
    {
        IdempotencyException => (StatusCodes.Status409Conflict, error.Message),
        TripException => (StatusCodes.Status400BadRequest, error.Message),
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

app.MapGet("/healthz", async (AppDbContext db, CancellationToken ct) =>
{
    var connected = await db.Database.CanConnectAsync(ct);
    return connected ? Results.Ok(new { status = "ok" }) : Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
});

app.MapTripEndpoints();
app.MapHub<TripHub>("/hubs/trips");
app.MapMcp("/mcp");
app.MapFallback(async context =>
{
    var path = context.Request.Path;
    if (path.StartsWithSegments("/api") || path.StartsWithSegments("/mcp") || path.StartsWithSegments("/hubs") || path.StartsWithSegments("/healthz"))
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
        await context.Response.WriteAsync("The trip planner UI has not been built.");
        return;
    }

    context.Response.ContentType = "text/html; charset=utf-8";
    await context.Response.SendFileAsync(index);
});

if (!app.Environment.IsEnvironment("Testing"))
{
    await using var scope = app.Services.CreateAsyncScope();
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    await db.Database.MigrateAsync();
    await scope.ServiceProvider.GetRequiredService<HimachalSeeder>().SeedAsync(CancellationToken.None);
}

app.Run();

public partial class Program;
