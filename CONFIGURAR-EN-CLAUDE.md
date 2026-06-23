# Configurar el servidor GitLab MCP en Claude

Esta guía explica cómo conectar `gitlab-mcp-server` a la app de escritorio de Claude para que puedas pedirle que consulte tus proyectos y repositorios de GitLab directamente desde el chat.

## Cómo funciona

Claude Desktop puede lanzar servidores MCP locales como subprocesos. No necesitas dejar nada corriendo en una terminal: cada vez que abres Claude, este ejecuta el servidor por ti usando la configuración que defines en un archivo JSON. El servidor se comunica con Claude por `stdio`.

## Paso 1 — Compilar el proyecto

El servidor corre desde el código JavaScript compilado en `dist/`. Si todavía no lo has hecho, en una terminal:

```bash
cd "/Users/elis/Documents/Claude/Projects/MCP Builder/gitlab-mcp-server"
npm install
npm run build
```

Esto genera `dist/index.js`, que es el archivo que Claude va a ejecutar.

## Paso 2 — Abrir el archivo de configuración de Claude

La configuración de servidores MCP vive en un archivo llamado `claude_desktop_config.json`.

**En macOS:**

```
~/Library/Application Support/Claude/claude_desktop_config.json
```

Lo más fácil es abrirlo desde la propia app: **Claude → Settings (Ajustes) → Developer → Edit Config**. Eso abre (o crea) el archivo en tu editor.

Si el archivo está vacío o no existe, parte de cero con `{}`.

## Paso 3 — Agregar el servidor de GitLab

Pega este bloque dentro del archivo. Si ya tienes otros servidores en `mcpServers`, añade solo la entrada `"gitlab"` junto a los demás (no dupliques la llave `mcpServers`).

```json
{
  "mcpServers": {
    "gitlab": {
      "command": "node",
      "args": ["/Users/elis/Documents/Claude/Projects/MCP Builder/gitlab-mcp-server/dist/index.js"],
      "env": {
        "GITLAB_BASE_URL": "https://gitlab.example.com",
        "GITLAB_TOKEN": "glpat-..."
      }
    }
  }
}
```

Qué significa cada parte:

- **`command`** → el programa que Claude ejecuta. Aquí es `node`.
- **`args`** → la ruta **absoluta** a `dist/index.js`. Ya está puesta con la ruta de tu proyecto; el espacio en "MCP Builder" no es problema porque va como un único elemento entre comillas.
- **`env`** → las variables de entorno que el servidor necesita:
  - `GITLAB_BASE_URL`: la URL de tu instancia (sin `/api/v4`).
  - `GITLAB_TOKEN`: tu Personal Access Token. Reemplaza `glpat-...` por el valor real del token `mcp` (scopes `api`, `read_api`, `read_repository`).

> El token va directo en este archivo. Trátalo como una credencial: no lo subas a Git ni lo compartas. Este archivo de config **no** forma parte del repositorio.

## Paso 4 — Reiniciar Claude

Guarda el archivo y **cierra Claude por completo** (no solo la ventana — en macOS, Cmd+Q), luego vuelve a abrirlo. Los servidores MCP solo se cargan al iniciar.

## Paso 5 — Verificar

Abre un chat nuevo y busca el ícono de herramientas/conectores. Deberían aparecer los 7 tools del servidor:

- `gitlab_list_projects`
- `gitlab_get_project`
- `gitlab_list_branches`
- `gitlab_list_commits`
- `gitlab_get_commit`
- `gitlab_list_repository_tree`
- `gitlab_get_file`

Prueba pidiéndole algo como:

> Lista mis proyectos de GitLab

o

> Muéstrame el archivo README.md del proyecto mygroup/backend en GitLab

## Solución de problemas

| Síntoma | Causa probable | Solución |
|---------|----------------|----------|
| El servidor no aparece | JSON mal formado | Valida que el JSON no tenga comas de más o llaves sin cerrar |
| "missing required environment variable" | Falta `GITLAB_BASE_URL` o `GITLAB_TOKEN` en `env` | Revisa el bloque `env` |
| Error 401 al usar un tool | Token inválido o expirado | Genera un nuevo PAT y actualiza `GITLAB_TOKEN` |
| Error 403 al usar un tool | El token no tiene los scopes correctos | El PAT necesita `read_api` (o `api`) y `read_repository` |
| "command not found: node" | Node no está en el PATH de la app | Usa la ruta absoluta a node en `command`, p. ej. `/usr/local/bin/node` (averíguala con `which node`) |

## Alternativa: mantener el token solo en `.env`

Si prefieres no escribir el token dentro del config de Claude, puedes dejar que el servidor lo lea desde el archivo `.env` del proyecto. En ese caso, lanza el servidor con `run.sh` en lugar de `node`:

```json
{
  "mcpServers": {
    "gitlab": {
      "command": "bash",
      "args": ["/Users/elis/Documents/Claude/Projects/MCP Builder/gitlab-mcp-server/run.sh"]
    }
  }
}
```

`run.sh` carga las variables desde `.env`, compila si hace falta y arranca el servidor. Así el token queda únicamente en `.env` (que está en `.gitignore`).
