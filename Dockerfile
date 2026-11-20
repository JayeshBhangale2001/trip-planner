FROM node:22-bookworm-slim AS ui
WORKDIR /src
COPY web/mindspace-ui/package.json web/mindspace-ui/package-lock.json ./
RUN npm ci
COPY web/mindspace-ui/ ./
COPY samples/welcome-vault /samples/welcome-vault
RUN npm run build

FROM node:22-bookworm-slim AS diagrams
WORKDIR /diagrams
COPY tools/diagram-engine/package*.json ./
RUN npm ci --omit=dev
COPY tools/diagram-engine/ ./

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY Mindspace.slnx ./
COPY src ./src
RUN dotnet publish src/Mindspace.Api/Mindspace.Api.csproj -c Release -o /app/publish /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
COPY --from=diagrams /usr/local/bin/node /usr/local/bin/node
COPY --from=diagrams /diagrams ./tools/diagram-engine
COPY --from=build /app/publish .
COPY --from=ui /src/dist/mindspace-ui/browser ./wwwroot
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
