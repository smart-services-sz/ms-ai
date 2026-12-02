<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## Project setup

```bash
$ npm install
```

## Configuracion de entorno (regla de cobertura)

El microservicio valida la direccion del reclamo contra un area de cobertura definida por variables de entorno.
La regla de negocio es: solo se aceptan reclamos dentro del area configurada.

Variables recomendadas:

```env
NATS_SERVERS=nats://localhost:4222
OPENAI_API_KEY=<tu_api_key>
OPENAI_MODEL=gpt-4o-mini

# Cobertura geografica
GEO_ALLOWED_COUNTRIES=Argentina
GEO_ALLOWED_ADMIN_AREAS=Funes,Santa Fe

# Hint para geocodificacion cuando el usuario no escribe ciudad
GEO_DEFAULT_CITY=Funes
GEO_DEFAULT_COUNTRY=Argentina

# TTL de conversacion en Redis
AI_CONVERSATION_TTL_SECONDS=86400
```

Notas:

- GEO_ALLOWED_ADMIN_AREAS acepta una lista separada por coma.
- Para este caso, Funes,Santa Fe aplica la cobertura en localidad y provincia.
- GEO_DEFAULT_CITY mejora la geocodificacion de direcciones incompletas como "Brown 2704".

## Consultar estado por WhatsApp (CU-009-002)

- Escribi `ESTADO REC-ABC123` (o `ESTADO ABC123`, sin el prefijo), envia el codigo solo o pregunta, por ejemplo, `¿Como va mi reclamo?`.
- Si no hay codigo, el bot lo pide; mientras lo espera acepta tambien el codigo sin `REC-`. Si hay varios, pide elegir uno por su codigo, sin mostrar otros reclamos asociados al numero.
- Se valida el codigo junto con el numero remitente verificado por el webhook firmado de Meta. Solo se responde con codigo, estado, categoria (en texto legible) y fecha de actualizacion, mas una sugerencia de proximo paso segun el estado (por ejemplo `CONFORME`/`DISCONFORME` si esta resuelto). No se piden datos personales adicionales ni se usa OpenAI.
- La consulta no altera el reclamo ni modifica un borrador de alta. Para habilitarla en un entorno existente, actualiza gateway y ms-reclamos antes de ms-ai y configura `META_WHATSAPP_APP_SECRET` en gateway.

## Comportamiento conversacional

Los textos del asistente estan centralizados en `src/conversation/conversation-messages.ts`.

- Si el primer mensaje ya trae el reclamo, se procesa directamente sin pasar por el saludo.
- Al pedir datos faltantes se confirma lo ya recibido y se pregunta solo por lo que falta.
- Mensajes como `ok`, `gracias` o `?` reciben un recordatorio de lo pendiente; si el borrador estaba completo y el alta fallo por un problema tecnico, reintentan la creacion.
- Si la categoria no esta habilitada, se informan las categorias activas del municipio.
- Con la conversacion cerrada, ningun mensaje queda sin respuesta: se agradece, se recuerda el codigo del ultimo reclamo o se inicia uno nuevo reutilizando el DNI/correo anterior. Si el mensaje ya describe un reclamo nuevo, se procesa directamente.

## Compile and run the project

```bash
# development
$ npm run start

# watch mode
$ npm run start:dev

# production mode
$ npm run start:prod
```

## Run tests

```bash
# unit tests
$ npm run test

# e2e tests
$ npm run test:e2e

# test coverage
$ npm run test:cov
```

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ npm install -g @nestjs/mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).
