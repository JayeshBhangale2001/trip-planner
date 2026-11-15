FROM node:22-bookworm-slim AS ui
WORKDIR /src
COPY web/trip-planner-ui/package.json web/trip-planner-ui/package-lock.json ./
RUN npm ci
COPY web/trip-planner-ui/ ./
COPY samples/welcome-vault /samples/welcome-vault
COPY samples/demo-vault /samples/demo-vault
RUN npm run build

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY TripPlanner.slnx ./
COPY src ./src
RUN dotnet publish src/TripPlanner.Api/TripPlanner.Api.csproj -c Release -o /app/publish /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
COPY --from=build /app/publish .
COPY --from=ui /src/dist/trip-planner-ui/browser ./wwwroot
COPY samples/welcome-vault ./seed/welcome-vault
COPY docker/entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
ENV ASPNETCORE_ENVIRONMENT=Production \
    DOTNET_gcServer=0 \
    DOTNET_gcConcurrent=0 \
    DOTNET_GCConserveMemory=9 \
    DOTNET_GCHeapHardLimit=10000000
EXPOSE 8080
ENTRYPOINT ["/entrypoint.sh"]
