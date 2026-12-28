# Reglas del Proyecto

## Restricción estricta de directorio de trabajo

- Trabaja **únicamente** dentro de la carpeta asignada para este proyecto:
  `C:\Users\Usuario\Desktop\Mis Herramientas\App Ventas con src`
- No leas, modifiques, crees, elimines ni ejecutes acciones o comandos que afecten a archivos, carpetas o rutas fuera de esa carpeta sin consultar previamente y obtener autorización explícita del usuario.
- Si alguna tarea requiere salir de `C:\Users\Usuario\Desktop\Mis Herramientas\App Ventas con src`, detente, explica el motivo y solicita autorización al usuario antes de hacer nada fuera de esta ruta.

## Pruebas visuales y flujo de entrega

- **No realices pruebas visuales en navegador** ni lances o manipules la aplicación en ejecución para probarla (para evitar alterar o borrar datos o copias de seguridad reales del usuario).
- Cuando termines todo lo que se te pida en cada tarea, avisa al usuario, enumera de forma clara todos los cambios realizados (archivos y modificaciones concretas) y espera a que el usuario lo compruebe y te pase el reporte.

## Diseño móvil (Smartphone vertical)

- Esta aplicación está diseñada para usarse en **smartphone con orientación vertical**.
- Prioriza siempre la comodidad visual y táctil: botones amplios y fáciles de pulsar con el pulgar, tipografía legible, jerarquía clara y evitar amontonar elementos en horizontal.

## Actualización obligatoria del Manual de Usuario

- Cualquier cambio, mejora o ampliación de funcionalidades en la aplicación **debe actualizar también el Manual de Usuario** integrado en `src/js/render/common.js` (`MANUAL_SECTIONS`), manteniendo al día la versión de caché correspondiente en `index.html` y `sw.js`.

## Iconos corporativos reales

- En toda la aplicación, los botones de acción de **Google Maps, Teléfono, WhatsApp y Mail (Outlook/correo)** deben utilizar siempre los **iconos corporativos reales** existentes (`window.renderCorpActionBtn(...)`), nunca iconos genéricos de sustitución.
