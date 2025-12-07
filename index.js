const express = require('express')
const cors = require('cors')
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');
require('dotenv').config()
const app = express()
const port = process.env.PORT || 3000

// middlewares
app.use(express.json());
app.use(cors());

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

    // Parcels
    // get parcels
    app.get('/parcels', async (req, res) => {
      const { email } = req.query;
      const query = {};
      if(email){
        query.senderEmail = email;
      }
      const cursor = parcelsCol.find(query);
      const allValues = await cursor.toArray();
      res.send(allValues);
    })

    // single parcel data
    app.get('/parcels/:id', async(req, res) => {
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
    app.delete('/parcels/:id', async(req, res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };
      const result = await parcelsCol.deleteOne(query);
      res.send(result);
    })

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