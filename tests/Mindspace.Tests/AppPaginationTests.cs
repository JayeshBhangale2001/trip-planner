using System.Text.Json;
using System.Text.Json.Nodes;
using Mindspace.Api.Mcp;
using Mindspace.Infrastructure.Vault;
namespace Mindspace.Tests;
public sealed class AppPaginationTests
{
    private static async Task Install(TestVault t)
    {
        var starter = DataEngine.Run("appCompositionStarter", new { template = "expenses" });
        var files = starter.GetProperty("files").EnumerateArray().Select(f => new CommandOperation("create", f.GetProperty("path").GetString()!, f.GetProperty("text").GetString(), null)).ToList();
        var app = JsonNode.Parse(files[1].Text!)!;
        app["queries"]!["transactions"]!["limit"] = 2;
        files[1] = files[1] with { Text = app.ToJsonString() };
        var db = JsonNode.Parse(files[0].Text!)!;
        for (var i = 1; i <= 5; i++) db["rows"]!.AsArray().Add(JsonSerializer.SerializeToNode(new {
            id = "row-" + i, created = "2026-11-27", updated = "2026-11-27",
            values = new { name = "Expense " + i, date = "2026-11-27", amount = i, fee = 0, currency = i == 5 ? "USD" : "INR", category = "Food", paid = false, notes = "" }
        }));
        files[0] = files[0] with { Text = db.ToJsonString() };
        await new CommandService(t.Db).Submit(null, "install-paged-expenses", files, default);
    }
    [Fact]
    public async Task Query_pages_use_complete_native_totals_and_do_not_write()
    {
        await using var t = await TestVault.Open(); await Install(t);
        var service = new AppCompositionService(t.Vault);
        var before = await t.Vault.ReadAsync(null, "Apps/Expenses/Transactions.database.json", default);
        var q = await service.Query("transactions", "{\"page\":1}");
        Assert.Equal(4, q.Result.GetProperty("count").GetInt32()); Assert.Equal(10, q.Result.GetProperty("sum").GetInt32());
        Assert.Equal(1, q.Result.GetProperty("page").GetInt32()); Assert.Equal(2, q.Result.GetProperty("pageCount").GetInt32());
        Assert.Equal(new[]{"row-3","row-4"}, q.Result.GetProperty("rows").EnumerateArray().Select(r => r.GetProperty("id").GetString()));
        Assert.Equal(before.Revision, q.DataRevision); Assert.Equal(1, q.AppRevision);
        var selected = await service.Query("transactions", "{\"page\":1}", "row-1");
        Assert.Single(selected.Result.GetProperty("rows").EnumerateArray());
        Assert.Empty((await service.Query("transactions", "{}", "row-5")).Result.GetProperty("rows").EnumerateArray());
        Assert.Equal(before.Text, (await t.Vault.ReadAsync(null, before.Path, default)).Text);
    }
    [Fact]
    public async Task Sort_ties_use_the_same_ordinal_identity_order_as_the_browser()
    {
        await using var t=await TestVault.Open();await Install(t);
        var file=await t.Vault.ReadAsync(null,"Apps/Expenses/Transactions.database.json",default);
        var db=JsonNode.Parse(file.Text!)!;var ids=new[]{"b","B","b-","Z"};for(var i=0;i<4;i++)db["rows"]![i]!["id"]=ids[i];
        await new CommandService(t.Db).Submit(null,"ordinal-sort-fixture",[new CommandOperation("update",file.Path,db.ToJsonString(),file.Revision)],default);
        var result=(await new AppCompositionService(t.Vault).Query("transactions")).Result;
        Assert.Equal(new[]{"B","Z"},result.GetProperty("rows").EnumerateArray().Select(row=>row.GetProperty("id").GetString()));
    }
    [Fact]
    public async Task Invalid_queries_and_state_are_rejected_and_empty_pages_are_defined()
    {
        await using var t = await TestVault.Open(); await Install(t); var service = new AppCompositionService(t.Vault);
        foreach (var state in new[]{"[]","null","bad json","{\"page\":-1}","{\"page\":0.5}","{\"page\":10000}","{\"unknown\":1}"})
            await Assert.ThrowsAsync<VaultException>(() => service.Query("transactions", state));
        await Assert.ThrowsAsync<VaultException>(() => service.Query("missing"));
        var q = (await service.Query("transactions", "{\"currency\":\"EUR\",\"page\":9999}")).Result;
        Assert.Equal(0, q.GetProperty("count").GetInt32()); Assert.Equal(0, q.GetProperty("page").GetInt32()); Assert.Equal(1, q.GetProperty("pageCount").GetInt32());
    }
}
