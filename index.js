const express = require('express')
const cors = require('cors')
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');
require('dotenv').config()
const crypto = require('crypto');

const app = express()
const port = process.env.PORT || 3000

// middlewares
app.use(express.json());
app.use(cors());


function generateTrackingId() {
  const prefix = "ZAP";
  const year = new Date().getFullYear();

  const randomPart = crypto
    .randomBytes(4)        // 4 bytes = 8 hex characters
    .toString("hex")
    .toUpperCase();

  return `${prefix}-${year}-${randomPart}`;
}

// setup payment using stripe
const stripe = require('stripe')(process.env.STRIPE_SECRET);

// db setup
const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASSWORD}@cluster0.oguoxou.mongodb.net/?appName=Cluster0`;

// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  }
});

async function run() {
  try {
    // Connect the client to the server	(optional starting in v4.7)
    await client.connect();

    app.get('/', (req, res) => {
      res.json({ status: 'running', message: 'zap shift server is running!' });
    })

    // database define
    const db = client.db('zap_shift_db');
    const parcelsCol = db.collection('parcels');
    const paymentCol = db.collection('payments');
    const usersCol = db.collection('users');
    const ridersCol = db.collection('riders');

    // users realted API
    app.post('/users', async(req, res) => {
      const user = req.body;

      // check if user already exist
      const isExist = await usersCol.findOne({email: user.email});
      if(isExist){
        return res.send({message: 'user already exist'});
      }

      user.role = 'user'; // default role is user
      user.createdAt = new Date();
      
      const result = await usersCol.insertOne(user);
      res.send(result);
    })

    // handle stripe apis
    app.post('/create-checkout-session', async (req, res) => {
      const paymentInfo = req.body;
      // console.log(paymentInfo)
      const amount = parseInt(paymentInfo.cost) * 100; // converting into cents
      const session = await stripe.checkout.sessions.create({
        line_items: [
          {
            price_data: {
              currency: 'USD',
              unit_amount: amount, // in cents
              product_data: {
                name: paymentInfo.parcelName
              }
            },
            quantity: 1,
          },
        ],
        customer_email: paymentInfo.senderEmail,
        mode: 'payment',
        metadata: { // product metadata
          parcelId: paymentInfo.parcelId,
          parcelName: paymentInfo.parcelName
        },
        success_url: `${process.env.SITE_DOMAIN}/dashboard/payment-success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${process.env.SITE_DOMAIN}/dashboard/payment-cancelled`,
      });
      // console.log(session);
      res.send({ url: session.url });
    });


    // verify success payment
    app.patch('/payment-success', async (req, res) => {
      const session_id = req.query.session_id; // getting session id from query
      // console.log(session_id);
      const session = await stripe.checkout.sessions.retrieve(session_id); // retriving data from stripe
      // console.log(session);

      if (session.payment_status === 'paid') { // if paymentstatus paid
        // create payment info to add on db
        const trackingId = generateTrackingId();
        const payment = {
          amount: session.amount_total / 100,
          currency: session.currency,
          customerEmail: session.customer_email,
          parcelId: session.metadata.parcelId,
          parcelName: session.metadata.parcelName,
          transactionId: session.payment_intent,
          paymentStatus: session.payment_status,
          paidAt: new Date(),
          trackingId: trackingId
        };

        // check if payment is already added
        const exisitingPayment = await paymentCol.findOne({ transactionId: session.payment_intent });
        if (exisitingPayment) {
          return res.send({ message: 'Payment already added', trackingId: exisitingPayment.trackingId, transactionId: exisitingPayment.transactionId });
        }
        const id = session.metadata.parcelId;
        const query = { _id: new ObjectId(id) };
        const update = {
          $set: {
            paymentStatus: 'paid',
            trackingId: trackingId
          }
        }
        const updateResult = await parcelsCol.updateOne(query, update);
        // return res.send({success: true, result});

        const addPaymentResult = await paymentCol.insertOne(payment); // add payment info to db
        return res.send({
          success: true,
          modifiedParcel: updateResult,
          paymentInfo: addPaymentResult,
          trackingId: trackingId
        });
      }
      res.send({ success: false });
    })

    // get payments
    app.get('/payments', async(req, res) => {
      const email = req.query.email;
      const query = {};
      if(email){
        query.customerEmail = email;
      }
      const cursor = paymentCol.find(query);
      const allValues = await cursor.toArray();
      res.send(allValues);
    });


    // Parcels
    // get parcels
    app.get('/parcels', async (req, res) => {
      const { email } = req.query;
      const query = {};
      if (email) {
        query.senderEmail = email;
      }
      const cursor = parcelsCol.find(query);
      const allValues = await cursor.toArray();
      res.send(allValues);
    })

    // single parcel data
    app.get('/parcels/:id', async (req, res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };
      const result = await parcelsCol.findOne(query);
      res.send(result);
    });

    // create a parcel
    app.post('/parcels', async (req, res) => {
      const parcel = req.body;
      // add creation date
      parcel.createdAt = new Date();
      const result = await parcelsCol.insertOne(parcel);
      res.send(result);
    })

    // delete a parcel
    app.delete('/parcels/:id', async (req, res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };
      const result = await parcelsCol.deleteOne(query);
      res.send(result);
    })

    // rider related api
    // get rider
    app.get('/riders', async(req, res) => {
      const status = req.query.status;
      const query = {};
      if(status){
        query.status = status
      }
      const cursor = ridersCol.find(query);
      const allValues = await cursor.toArray();
      res.send(allValues);
    });

    app.get('/riders/:id', async(req, res) => {
      const { id } = req.params;
      const query = { _id: new ObjectId(id) };
      const result = await ridersCol.findOne(query);
      res.send(result);
    })

    // create a rider
    app.post('/riders', async(req, res) => {
      const rider = req.body;
      rider.status = 'pending';
      const result = await ridersCol.insertOne(rider);
      res.send(result);
    });

    // update rider status
    app.patch('/riders/:id', async(req, res) => {
      const { id } = req.params;
      const updatedInfo = req.body;
      const query = { _id: new ObjectId(id) };
      const updates = {
        $set: {
          status: updatedInfo.status
        }
      }
      const result = await ridersCol.updateOne(query, updates);
      const finalResult = {};
      finalResult.riderStatus = result;

      // update rider role from user to rider
      if(updatedInfo.status === 'active'){
        const updates = {
          $set: {
            role: 'rider'
          }
        };
        const roleResult = await usersCol.updateOne({email: updatedInfo.email}, updates);
        finalResult.roleResult = roleResult;
      }
      res.send(finalResult);
    });

    app.listen(port, () => {
      console.log(`zap shift server is running on port ${port}`)
    })

    // Send a ping to confirm a successful connection
    await client.db("admin").command({ ping: 1 });
    console.log("Pinged your deployment. You successfully connected to MongoDB!");
  } finally {
    // Ensures that the client will close when you finish/error
    // await client.close();
  }
}
run().catch(console.dir);