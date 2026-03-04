const database = 'crudzaso_delivery_ops';
use(database);

const collections = ['customers', 'sellers', 'categories', 'products', 'orders'];
collections.forEach(col => {
  db.getCollection(col).drop();
});

console.log("--- Base de datos limpia ---");

db.products.createIndex({ "seller_id": 1, "price": 1 });

db.orders.createIndex({ "customer_id": 1, "created_at": -1 });

db.orders.createIndex({ "status": 1, "fulfillment.status": 1 });

db.products.createIndex({ name: "text", description: "text" });

console.log("--- Índices creados exitosamente ---");

db.createCollection("orders_validated", {
   validator: {
      $jsonSchema: {
         bsonType: "object",
         required: [ "customer_id", "status", "items" ],
         properties: {
            status: {
               enum: [ "CREATED", "PAID", "IN_PROGRESS", "DELIVERED", "CANCELED", "REFUNDED" ],
               description: "Solo estados permitidos por la regla de negocio"
            }
         }
      }
   }
});

console.log("--- Configuración finalizada ---");