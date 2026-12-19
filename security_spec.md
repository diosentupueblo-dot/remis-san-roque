# Security Specification — Remis San Roque (Cliente, Chofer y Dueño)

## 1. Roles & Data Invariants
1. **Cliente**: Usuario autenticado con Google verificado (sin formularios de datos personales; nombre/teléfono opcionales tomados del perfil de Google). Crea `/viajes/{viajeId}` con `clienteUid == request.auth.uid`, `choferUid == ""`, `estado == "Pendiente"`, `movil == ""`, `adicional_monto in [0, 1000, 2000, 3000]`, y `monto_total == monto_base + adicional_monto`. Sólo lee sus propios viajes y puede enviar mensajes en `/viajes/{viajeId}/mensajes` únicamente cuando el viaje ya fue aceptado por un chofer (`choferUid != ""`).
2. **Chofer**: Usuario autenticado con Google verificado. Crea su ficha permanente `/choferes/{request.auth.uid}` con nombre y apellido, número de documento (DNI), celular, WhatsApp, auto, patente, foto del auto (`fotoData`), carnet de conducir (`licencia`), `disponible`, `rol == "chofer"` y `estado == "pendiente"`. Puede editar sus propios datos y cambiar su botón `disponible` (`true`/`false`), pero NUNCA puede auto-aprobarse ni quitarse una pausa (`estado` solo es modificable por el dueño `diosentupueblo@gmail.com`). Únicamente cuando `estado == "aprobado"` puede ver viajes pendientes, aceptar viajes y chatear en vivo con el cliente asignado. Mientras está `"pendiente"` o `"pausado"`, conserva todos sus datos pero no recibe ningún viaje.
3. **Dueño / Central (Jesus — `diosentupueblo@gmail.com`)**: Acceso completo de lectura y despacho sobre `/viajes`, `/choferes` y `/configuracion/tarifas`. Puede **PAUSAR** (`estado: "pausado"`) o **REANUDAR / Aprobar** (`estado: "aprobado"`) a cualquier chofer sin borrar nunca su registro (`/choferes` tiene `allow delete: if false;`), configurar tarifas y porcentaje de comisión, y consultar el resumen mensual de viajes y comisiones.
4. **PII & Chat Isolation**: Ningún cliente ni chofer puede leer perfiles `/choferes` ajenos. Los mensajes `/viajes/{viajeId}/mensajes` validan en `create` contra el viaje padre (`get()`) que `remitenteUid == request.auth.uid` pertenezca al pasajero o chofer asignado y restringen `get`/`list` exclusivamente al cliente del viaje, al chofer del viaje o al dueño.

## 2. Dirty Dozen Security Payloads (Expected: PERMISSION_DENIED)
1. Non-owner user attempting to modify `/configuracion/tarifas` (rates or commission).
2. Driver attempting to delete `/choferes/{id}` (explicitly blocked for all clients, even admin).
3. Driver attempting to self-approve or unpause (`estado: "aprobado"`) on create or update.
4. Paused driver (`estado == "pausado"`) attempting to list or accept `/viajes`.
5. Unrelated third user attempting to read or write `/viajes/{viajeId}/mensajes/{msgId}`.
6. Client or driver sending chat message on an unaccepted trip (`choferUid == ""`).
7. Chat sender spoofing `remitenteUid` or `remitenteRol` to impersonate the other party.
8. Driver uploading oversized or non-image `fotoData` payload (`> 90KB` or non-data-image URL).
9. Shadow field injection on `/choferes`, `/viajes`, `/mensajes`, or `/configuracion`.
10. Driver modifying trip `valor`, `origen`, `destino`, or `clienteUid` without valid transition.
11. Unverified email user attempting any read or write.
12. Editing or deleting immutable chat messages (`mensajes` update/delete denied).
