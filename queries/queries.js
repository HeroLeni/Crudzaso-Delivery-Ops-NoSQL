use('crudzaso_delivery_ops');

db.products.find({ 
    seller_id: ObjectId("75000001"), 
    is_active: true 
}).sort({ price: 1 });

db.orders.find({
    customer_id: ObjectId("65000001"),
    created_at: {
        $gte: ISODate("2024-03-01T00:00:00Z"),
        $lte: ISODate("2024-03-31T23:59:59Z")
    }
});

db.orders.find({
    status: "PAID",
    "fulfillment.status": "PENDING"
});

db.products.find({ 
    $text: { $search: "Auditoría" } 
});

db.orders.aggregate([
    { $project: {
        order_id: "$_id",
        total_items: { $sum: "$items.quantity" },
        total_amount: { $sum: { 
            $map: {
                input: "$items",
                as: "item",
                in: { $multiply: ["$$item.quantity", "$item.unit_price"] }
            }
        }}
    }}
]);

db.orders.aggregate([
    { $unwind: "$items" },
    { $group: {
        _id: "$items.product_id",
        total_sold: { $sum: "$items.quantity" },
        product_name: { $first: "$items.name" }
    }},
    { $sort: { total_sold: -1 } },
    { $limit: 3 }
]);

db.orders.aggregate([
    { $unwind: "$items" },
    { $group: {
        _id: "$items.product_id",
        total_revenue: { $sum: { $multiply: ["$items.quantity", "$items.unit_price"] } },
        product_name: { $first: "$items.name" }
    }},
    { $sort: { total_revenue: -1 } },
    { $limit: 3 }
]);

db.orders.aggregate([
    { $match: { "payments.status": "APPROVED" } },
    { $unwind: "$items" },
    { $lookup: {
        from: "products",
        localField: "items.product_id",
        foreignField: "_id",
        as: "product_info"
    }},
    { $unwind: "$product_info" },
    { $group: {
        _id: "$product_info.seller_id",
        total_income: { $sum: { $multiply: ["$items.quantity", "$items.unit_price"] } }
    }},
    { $lookup: {
        from: "sellers",
        localField: "_id",
        foreignField: "_id",
        as: "seller_details"
    }},
    { $sort: { total_income: -1 } },
    { $limit: 3 }
]);

db.orders.aggregate([
    { $match: { status: { $in: ["PAID", "DELIVERED"] } } },
    { $group: {
        _id: "$customer_id",
        order_count: { $sum: 1 },
        total_spent: { $sum: { 
            $reduce: {
                input: "$items",
                initialValue: 0,
                in: { $add: ["$$value", { $multiply: ["$$this.quantity", "$this.unit_price"] }] }
            }
        }}
    }},
    { $match: { order_count: { $gte: 2 } } }
]);

db.orders.aggregate([
    { $match: { "payments.status": "APPROVED" } },
    { $group: {
        _id: { 
            month: { $month: "$created_at" }, 
            year: { $year: "$created_at" } 
        },
        monthly_revenue: { $sum: { 
            $reduce: {
                input: "$items",
                initialValue: 0,
                in: { $add: ["$$value", { $multiply: ["$$this.quantity", "$this.unit_price"] }] }
            }
        }}
    }},
    { $sort: { "_id.year": -1, "_id.month": -1 } }
]);

db.orders.aggregate([
    { $match: { status: "PAID" } },
    { $addFields: {
        has_approved_payment: {
            $gt: [ { $size: { $filter: {
                input: "$payments",
                as: "p",
                cond: { $eq: ["$$p.status", "APPROVED"] }
            }}}, 0 ]
        }
    }},
    { $match: { has_approved_payment: false } },
    { $project: { _id: 1, customer_id: 1, status: 1, payments: 1 } }
]);