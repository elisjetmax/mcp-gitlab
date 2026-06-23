# Cómo funciona el servidor GitLab MCP

Esta guía explica qué es este servidor, cómo trabaja por dentro, qué herramientas ofrece, y —tan importante como lo anterior— qué **no** puede hacer.

## Qué es MCP, en breve

MCP (Model Context Protocol) es un estándar que permite que un asistente de IA como Claude use herramientas externas de forma controlada. En vez de que Claude "adivine" datos de tu GitLab, este servidor le da herramientas concretas que consultan la API real de tu instancia y devuelven datos verídicos.

El flujo es siempre el mismo:

```
Tú (en el chat)  →  Claude  →  herramienta del servidor MCP  →  API de GitLab  →  respuesta  →  Claude  →  Tú
```

Claude decide *qué* herramienta llamar y con *qué* parámetros según lo que le pides en lenguaje natural. El servidor traduce esa llamada a una petición HTTP autenticada contra `https://tu-instancia-gitlab/api/v4/...`, da formato a la respuesta, y se la devuelve a Claude.

## Arquitectura por dentro

El servidor está escrito en TypeScript y organizado así:

- **`src/index.ts`** — punto de entrada. Valida que existan las variables de entorno, elige el transporte (`stdio` por defecto) y registra las herramientas.
- **`src/services/client.ts`** — el cliente HTTP compartido. Centraliza la autenticación con el token, la paginación, el manejo de errores y el formateo de respuestas. Toda herramienta pasa por aquí.
- **`src/tools/projects.ts`** — la definición de las 7 herramientas: su nombre, descripción, parámetros validados y la lógica que llama a la API.
- **`src/schemas/common.ts`** — validaciones reutilizables (paginación, formato, IDs) con Zod.
- **`src/types.ts`** y **`src/constants.ts`** — tipos de datos de GitLab y constantes de configuración.

### Autenticación

El servidor usa tu Personal Access Token (`GITLAB_TOKEN`) en la cabecera `PRIVATE-TOKEN` de cada petición. El token nunca se escribe en el código: se lee de una variable de entorno. Los permisos de Claude son exactamente los del token — ni más, ni menos.

### Formato de respuesta

Cada herramienta puede devolver los datos en `markdown` (legible, por defecto) o `json` (estructurado). Las respuestas muy grandes se recortan a 25.000 caracteres con un aviso, para no saturar el contexto; en esos casos se usa la paginación para ver más.

## Las 7 herramientas

Todas son de **solo lectura** y aceptan `response_format` (`markdown`/`json`) y, donde aplica, paginación (`page`, `per_page`).

### `gitlab_list_projects` — Listar / buscar proyectos
Encuentra proyectos por nombre, o lista los que posees o de los que eres miembro.
- Parámetros clave: `search`, `owned`, `membership`, `order_by`, `sort`.
- Ejemplo: *"Busca el proyecto backend-api"* o *"Lista los repos de los que soy miembro"*.

### `gitlab_get_project` — Detalle de un proyecto
Información completa de un proyecto: rama por defecto, visibilidad, URLs de clonado, estrellas, etc.
- Parámetro clave: `project_id` (ID numérico o ruta `grupo/repo`).
- Ejemplo: *"¿Cuál es la rama por defecto del proyecto mygroup/backend?"*

### `gitlab_list_branches` — Listar ramas
Las ramas del repo, con su commit de punta y banderas (default, protegida, fusionada).
- Parámetros clave: `project_id`, `search`.
- Ejemplo: *"¿Qué ramas contienen 'release' en mygroup/app?"*

### `gitlab_list_commits` — Listar commits
Historial de commits, filtrable por rama, archivo o rango de fechas.
- Parámetros clave: `project_id`, `ref_name`, `path`, `since`, `until`.
- Ejemplo: *"Commits a README.md desde el 1 de enero en main"*.

### `gitlab_get_commit` — Detalle de un commit
Un commit específico con su mensaje completo, autor, fechas y estadísticas de líneas (+/-).
- Parámetros clave: `project_id`, `sha`.
- Ejemplo: *"Muéstrame el commit abc1234 de mygroup/app"*.

### `gitlab_list_repository_tree` — Explorar archivos
Lista archivos y carpetas en una ruta del repo, opcionalmente recursivo. Útil para "navegar" antes de leer un archivo.
- Parámetros clave: `project_id`, `path`, `ref`, `recursive`.
- Ejemplo: *"¿Qué hay dentro de src/ en mygroup/app?"*

### `gitlab_get_file` — Leer un archivo
Devuelve el contenido decodificado de un archivo.
- Parámetros clave: `project_id`, `file_path`, `ref`.
- Ejemplo: *"Lee src/main.py en la rama develop"*.

## Qué SÍ puede hacer

- Buscar y listar proyectos/repositorios a los que tu token tiene acceso.
- Inspeccionar ramas, commits e historial (con filtros por fecha, ruta o rama).
- Navegar la estructura de archivos de un repo y leer el contenido de archivos.
- Responder preguntas combinando varias herramientas (p. ej. *"¿quién hizo el último cambio al archivo X?"* → lista commits del archivo → detalle del commit).
- Entregar los datos en formato legible o en JSON para procesarlos.

## Qué NO puede hacer (por diseño)

Este servidor es **estrictamente de solo lectura**. No incluye, a propósito:

- **Escritura de ningún tipo**: no crea, edita ni borra proyectos, ramas, archivos ni commits. No hace push ni merge.
- **Merge Requests**: no lista, crea, comenta ni aprueba MRs.
- **Issues**: no gestiona incidencias ni comentarios.
- **CI/CD**: no consulta ni dispara pipelines, jobs o logs.
- **Administración**: no gestiona usuarios, grupos, permisos ni configuración de la instancia.

Estas capacidades se eligieron dejar fuera para mantener el servidor seguro y enfocado en consulta de código. Se pueden añadir más adelante si las necesitas.

## Otros límites importantes

- **Permisos**: solo puede ver lo que tu token puede ver. Si no tienes acceso a un proyecto privado, la herramienta tampoco.
- **Scopes del token**: requiere `read_api` (o `api`) para proyectos/ramas/commits y `read_repository` para el árbol de archivos y leer contenido. Sin ellos, devuelve error 403.
- **Tamaño de respuesta**: el contenido se recorta a 25.000 caracteres; archivos o listados muy grandes pueden venir truncados (usa paginación o rutas más específicas).
- **Archivos binarios**: `gitlab_get_file` está pensado para texto/código. Un binario (imágenes, PDFs) se devolverá decodificado pero no será legible.
- **Datos en tiempo real**: cada llamada consulta la API en el momento, así que refleja el estado actual; pero Claude solo "ve" lo que pide explícitamente con una herramienta.

## Seguridad

- El token se pasa por variable de entorno, nunca en el código ni en el repositorio.
- El servidor solo realiza operaciones de lectura, por lo que no puede causar cambios destructivos en GitLab aunque algo salga mal.
- Con transporte HTTP, el servidor se enlaza solo a `127.0.0.1` (no se expone a la red).
