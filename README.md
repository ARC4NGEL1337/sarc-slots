# SARC · Inventario por slots

Módulo privado para Foundry VTT 14 y Nimble. Probado con Foundry 14.371 y Nimble 0.12.0.

## Instalación con Git

Tras aceptar la invitación, inicia sesión en GitHub con una cuenta autorizada. Cierra Foundry y abre una terminal en la carpeta Data/modules de tu directorio de datos. Ejecuta

    git clone https://github.com/ARC4NGEL1337/sarc-slots.git sarc-slots

Si ya existe la carpeta, guarda una copia fuera de modules antes de instalar. Abre Foundry, activa SARC en el mundo y entra en Inventory → Slots.

## Actualizar

Con Foundry cerrado, desde Data/modules ejecuta

    git -C sarc-slots pull --ff-only

Si Git informa de conflictos, guarda tus cambios antes de continuar. No fuerces la actualización.

## Alternativa sin Git

Descarga sarc-slots.zip desde [la última versión privada](https://github.com/ARC4NGEL1337/sarc-slots/releases/latest) e instala su contenido en Data/modules/sarc-slots con Foundry cerrado. El archivo module.json debe quedar directamente en esa carpeta. Para actualizar, guarda una copia y reemplaza los dos archivos del módulo. No mezcles esta instalación con la de Git.

En GitHub, activa Watch → Custom → Releases para recibir avisos. El actualizador de Foundry sin autenticar no puede descargar estas versiones privadas.

## Uso

Arrastra los objetos o pulsa el objeto y luego el destino. El GM puede configurar la capacidad de cada ficha y elegir el tamaño en cada objeto. Clic derecho en un espacio vacío de Backpack alterna Pocket. Descartar elimina una unidad tras confirmar. Pasar requiere permisos sobre las dos fichas y manos libres en el receptor.

Haz una copia del mundo antes de actualizar y prueba los cambios en un mundo de pruebas. Las transferencias entre jugadores y las fichas de NPC siguen en pruebas.
