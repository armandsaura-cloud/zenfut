# Seguridad

## Cómo informar de una vulnerabilidad

Usa el informe privado de vulnerabilidades de GitHub: pestaña **Security** del repositorio, **Report a vulnerability**. Así el aviso llega solo a quien mantiene el proyecto y no es público hasta que haya una corrección.

Por favor, no abras una incidencia pública ni publiques los detalles antes de que se haya corregido. Indica qué has encontrado, cómo reproducirlo y qué versión afecta.

## Qué se considera en alcance

- La aplicación de escritorio y el sitio web.
- El flujo de datos diarios y la firma de los paquetes de datos (los paquetes publicados llevan una firma Ed25519 que la aplicación comprueba antes de usarlos).

Este proyecto no pide ni recoge datos personales en este canal.
